import os
from contextlib import asynccontextmanager
from datetime import datetime, timedelta, timezone
from typing import Optional
import httpx
import subprocess
from dotenv import load_dotenv
from fastapi import Depends, FastAPI, Header, HTTPException, Request
from starlette.concurrency import run_in_threadpool
import jwt
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
from prisma import Prisma
from svix.webhooks import Webhook, WebhookVerificationError
import google.generativeai as genai
from slowapi import Limiter, _rate_limit_exceeded_handler
from slowapi.util import get_remote_address
from slowapi.errors import RateLimitExceeded
from fastapi_cache import FastAPICache
from fastapi_cache.backends.inmemory import InMemoryBackend
from fastapi_cache.decorator import cache
from fastapi.responses import Response
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError
from dna import coding_dna

load_dotenv()

# Database initialization
db = Prisma()

# Rate limiting 
def get_real_ip(request: Request) -> str:
    """Extract real IP from Render's load balancer proxied headers."""
    forwarded_for = request.headers.get("X-Forwarded-For")
    if forwarded_for:
        return forwarded_for.split(",")[0].strip()
    return get_remote_address(request)


@asynccontextmanager
async def lifespan(app: FastAPI):
    # Ensure prisma client is generated on Render boot
    if os.environ.get("RENDER"):
        try:
            subprocess.run(["prisma", "generate"], check=True)
        except subprocess.CalledProcessError as e:
            print(f"Warning: Prisma generation failed during startup: {e}")

    # Connect to the database on startup
    await db.connect()
    # Initialize cache backend
    FastAPICache.init(InMemoryBackend())
    yield
    # Disconnect from the database on shutdown
    await db.disconnect()


limiter = Limiter(key_func=get_real_ip)
app = FastAPI(title="DevTrackr", lifespan=lifespan)
app.state.limiter = limiter
app.add_exception_handler(RateLimitExceeded, _rate_limit_exceeded_handler)

CLERK_WEBHOOK_SECRET = os.getenv("CLERK_WEBHOOK_SECRET")
CLERK_SECRET_KEY = os.getenv("CLERK_SECRET_KEY")
GITHUB_TOKEN = os.getenv("GITHUB_TOKEN")  # optional; any GitHub token, no scopes needed
GEMINI_API_KEY = os.getenv("GEMINI_API_KEY")

if GEMINI_API_KEY:
    genai.configure(api_key=GEMINI_API_KEY)

# Configure CORS
ALLOWED_ORIGINS = os.getenv("ALLOWED_ORIGINS", "")
origins = [origin.strip() for origin in ALLOWED_ORIGINS.split(',')] if ALLOWED_ORIGINS else []

app.add_middleware(
    CORSMiddleware,
    allow_origins=origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Auth: every user-facing endpoint gets the Clerk user ID from a verified session token,
# never from the URL, so nobody can read or change another user's data.
CLERK_JWKS = jwt.PyJWKClient(
    "https://api.clerk.com/v1/jwks",
    # Clerk's API rejects Python's default urllib User-Agent with 403
    headers={"Authorization": f"Bearer {CLERK_SECRET_KEY}", "User-Agent": "DevTrackr-backend"},
)


async def current_user_id(authorization: Optional[str] = Header(None)) -> str:
    if not authorization or not authorization.startswith("Bearer "):
        raise HTTPException(status_code=401, detail="Missing session token")
    token = authorization.removeprefix("Bearer ")
    try:
        key = await run_in_threadpool(CLERK_JWKS.get_signing_key_from_jwt, token)  # keys are cached after first fetch
        claims = jwt.decode(token, key.key, algorithms=["RS256"], leeway=5,
                            options={"require": ["exp", "iat", "sub"]})
    except jwt.PyJWTError:
        raise HTTPException(status_code=401, detail="Invalid or expired session token")
    # Reject tokens minted for some other site (Clerk's recommended `azp` check)
    if claims.get("azp") and origins and claims["azp"] not in origins:
        raise HTTPException(status_code=401, detail="Token issued for an unknown origin")
    return claims["sub"]


# Pydantic models for API
class UserCreate(BaseModel):
    email: str
    name: Optional[str] = None
    avatarUrl: Optional[str] = None


# Root and Health Check
@app.get("/")
async def root():
    return {"message": "DevTrackr is Active!🚀"}

@app.get("/healthz")
async def health_check():
    return {"status": "ok"}

@app.head("/healthz")
async def health_check_head():
    return Response(status_code=200)

@app.get("/db_status")
async def database_status():
    try:
        user_count = await db.user.count()
        repo_row_count = await db.repo.count()
        return {
            "status": "connected",
            "user_count": user_count,
            "repo_rows": repo_row_count
        }
    except Exception as e:
        print(f"db_status error: {e}")  # log it; don't leak DB details to the public
        return {"status": "error"}


# Clerk Webhooks
@app.post("/webhooks/clerk")
async def clerk_webhook(
    request: Request,
    x_svix_signature: str = Header(None),
    x_svix_id: str = Header(None),
    x_svix_timestamp: str = Header(None)
):
    if not CLERK_WEBHOOK_SECRET:
        print("CRITICAL: CLERK_WEBHOOK_SECRET not set. Cannot verify webhook.")
        raise HTTPException(status_code=500, detail="Server misconfiguration: Webhook secret missing")

    payload = await request.body()

    if not x_svix_signature or not x_svix_id or not x_svix_timestamp:
        raise HTTPException(status_code=400, detail="Missing svix headers")

    wh = Webhook(CLERK_WEBHOOK_SECRET)
    try:
        evt = wh.verify(payload, {
            "svix-id": x_svix_id,
            "svix-signature": x_svix_signature,
            "svix-timestamp": x_svix_timestamp,
        })
    except WebhookVerificationError:
        raise HTTPException(status_code=400, detail="Invalid signature")

    data = evt.get("data")
    event_type = evt.get("type")

    if event_type in ["user.created", "user.updated"]:
        clerk_id = data.get("id")
        email_addresses = data.get("email_addresses", [])
        email = email_addresses[0].get("email_address") if email_addresses else None
        first_name = data.get("first_name") or ""
        last_name = data.get("last_name") or ""
        name = f"{first_name} {last_name}".strip()
        avatar_url = data.get("image_url")

        await db.user.upsert(
            where={'clerkId': clerk_id},
            data={
                'create': {
                    'clerkId': clerk_id,
                    'email': email or "",
                    'name': name,
                    'avatarUrl': avatar_url
                },
                'update': {
                    'email': email or "",
                    'name': name,
                    'avatarUrl': avatar_url
                }
            }
        )

    return {"status": "success"}


# GitHub API Client
class GitHubClient:
    """Reads PUBLIC GitHub data. The optional server token only raises the rate limit (60 -> 5000 req/hour)."""
    def __init__(self, username: str):
        self.username = username
        self.base_url = "https://api.github.com"
        self.headers = {"Accept": "application/vnd.github.v3+json"}
        if GITHUB_TOKEN:
            self.headers["Authorization"] = f"token {GITHUB_TOKEN}"

    async def get_repositories(self):
        """Fetch ALL public repos across all pages — no artificial limits."""
        all_repos = []
        page = 1
        async with httpx.AsyncClient() as client:
            while True:
                response = await client.get(
                    f"{self.base_url}/users/{self.username}/repos?sort=updated&per_page=100&page={page}",
                    headers=self.headers
                )
                response.raise_for_status()
                batch = response.json()
                all_repos.extend(batch)
                # GitHub returns fewer than 100 results on the last page
                if len(batch) < 100:
                    break
                page += 1
        return all_repos

    async def get_commits(self, owner: str, repo_name: str, since: str = None):
        url = f"{self.base_url}/repos/{owner}/{repo_name}/commits?per_page=50"
        if since:
            url += f"&since={since}"
        async with httpx.AsyncClient() as client:
            response = await client.get(url, headers=self.headers)
            if response.status_code == 409:  # empty repo
                return []
            response.raise_for_status()
            return response.json()

    async def get_pull_requests(self, owner: str, repo_name: str):
        async with httpx.AsyncClient() as client:
            response = await client.get(
                f"{self.base_url}/repos/{owner}/{repo_name}/pulls?state=all&per_page=30",
                headers=self.headers
            )
            if response.status_code in [404, 409]:
                return []
            response.raise_for_status()
            return response.json()


async def get_github_username(clerk_user_id: str = Depends(current_user_id)):
    """The user's GitHub login, from their Clerk GitHub connection (works with Clerk's shared credentials)."""
    if not CLERK_SECRET_KEY:
        raise HTTPException(status_code=500, detail="Clerk Secret Key not configured")

    async with httpx.AsyncClient() as client:
        response = await client.get(
            f"https://api.clerk.com/v1/users/{clerk_user_id}",
            headers={"Authorization": f"Bearer {CLERK_SECRET_KEY}"}
        )
    if response.status_code != 200:
        raise HTTPException(status_code=400, detail="Could not load user from Clerk")

    for account in response.json().get("external_accounts", []):
        if account.get("provider") == "oauth_github" and account.get("username"):
            return account["username"]
    raise HTTPException(status_code=400, detail="No GitHub account connected")


def _dt(value: Optional[str]) -> Optional[datetime]:
    return datetime.fromisoformat(value) if value else None  # Python 3.11+ parses GitHub's trailing "Z"


async def save_github_data(user_id: str, repos: list, commits: list, prs: list):
    """Write one sync's results as rows. Repos upsert, commits insert-if-new (sha is unique per user),
    PRs are replaced because their state changes (open -> merged)."""
    repo_ids = {}
    for r in repos:
        fields = {
            'name': r['name'], 'fullName': r['fullName'], 'description': r.get('description'),
            'language': r.get('language'), 'stargazersCount': r.get('stargazersCount', 0),
            'forksCount': r.get('forksCount', 0), 'htmlUrl': r.get('htmlUrl'), 'updatedAt': _dt(r.get('updatedAt')),
        }
        row = await db.repo.upsert(
            where={'userId_githubId': {'userId': user_id, 'githubId': r['githubId']}},
            data={'create': {'userId': user_id, 'githubId': r['githubId'], **fields}, 'update': fields},
        )
        repo_ids[r['fullName']] = row.id

    # Repos gone from GitHub (deleted / made private) take their commits and PRs with them (cascade)
    await db.repo.delete_many(where={'userId': user_id, 'githubId': {'not_in': [r['githubId'] for r in repos]}})

    commit_rows = [
        {'userId': user_id, 'repoId': repo_ids[c['repoFullName']], 'sha': c['sha'], 'message': c['message'],
         'date': _dt(c['date']), 'authorName': c.get('authorName'), 'authorEmail': c.get('authorEmail')}
        for c in commits if c.get('repoFullName') in repo_ids
    ]
    if commit_rows:
        await db.gitcommit.create_many(data=commit_rows, skip_duplicates=True)

    pr_rows = [
        {'userId': user_id, 'repoId': repo_ids[p['repoFullName']], 'githubId': p['githubId'], 'number': p['number'],
         'title': p['title'], 'state': p['state'], 'mergedAt': _dt(p.get('mergedAt')),
         'htmlUrl': p.get('htmlUrl'), 'createdAt': _dt(p.get('createdAt'))}
        for p in prs if p.get('repoFullName') in repo_ids
    ]
    async with db.tx() as tx:
        await tx.gitpullrequest.delete_many(where={'userId': user_id})
        if pr_rows:
            await tx.gitpullrequest.create_many(data=pr_rows, skip_duplicates=True)


async def daily_commits(user_id: str, repo_name: Optional[str] = None) -> list[int]:
    """Commits per UTC day for the last 30 days (oldest first), counted by Postgres."""
    start = datetime.now(timezone.utc).date() - timedelta(days=29)
    rows = await db.query_raw(
        '''SELECT to_char(c."date", 'YYYY-MM-DD') AS day, count(*)::int AS n
           FROM "GitCommit" c JOIN "Repo" r ON r."id" = c."repoId"
           WHERE c."userId" = $1 AND c."date" >= $2::date
             AND ($3::text IS NULL OR r."name" = $3 OR r."fullName" = $3)
           GROUP BY day''',
        user_id, start.isoformat(), repo_name,
    )
    counts = {row['day']: row['n'] for row in rows}
    return [counts.get((start + timedelta(days=i)).isoformat(), 0) for i in range(30)]


def days_ago(n: int) -> datetime:
    return datetime.now(timezone.utc) - timedelta(days=n)


# GitHub Sync Route
@app.post("/sync-github")
@limiter.limit("2/minute")
async def sync_github_data(request: Request, clerk_user_id: str = Depends(current_user_id)):
    user = await db.user.find_unique(where={'clerkId': clerk_user_id})
    if not user:
        raise HTTPException(status_code=404, detail="User not found in database")

    username = await get_github_username(clerk_user_id)
    gh = GitHubClient(username)

    # Fetch all repos (up to 100 most recently updated)
    raw_repos = await gh.get_repositories()

    # Build JSON arrays for each table
    repos_list = []
    commits_list = []
    prs_list = []

    for repo_info in raw_repos:
        owner = repo_info['owner']['login']
        repo_name = repo_info['name']

        # Structured repo entry
        repos_list.append({
            "githubId": repo_info['id'],
            "name": repo_info['name'],
            "fullName": repo_info['full_name'],
            "description": repo_info.get('description'),
            "language": repo_info.get('language'),
            "stargazersCount": repo_info.get('stargazers_count', 0),
            "forksCount": repo_info.get('forks_count', 0),
            "htmlUrl": repo_info.get('html_url'),
            "updatedAt": repo_info.get('updated_at'),
        })

        # Fetch commits for this repo
        try:
            raw_commits = await gh.get_commits(owner, repo_name)
            for c in raw_commits:
                commits_list.append({
                    "sha": c['sha'],
                    "message": c['commit']['message'],
                    "date": c['commit']['author']['date'],
                    "authorName": c['commit']['author'].get('name'),
                    "authorEmail": c['commit']['author'].get('email'),
                    "repoName": repo_name,
                    "repoFullName": repo_info['full_name'],
                })
        except Exception as e:
            print(f"Error fetching commits for {repo_name}: {e}")

        # Fetch pull requests for this repo
        try:
            raw_prs = await gh.get_pull_requests(owner, repo_name)
            for pr in raw_prs:
                prs_list.append({
                    "githubId": pr['id'],
                    "number": pr['number'],
                    "title": pr['title'],
                    "state": pr['state'],
                    "mergedAt": pr.get('merged_at'),
                    "repoName": repo_name,
                    "repoFullName": repo_info['full_name'],
                    "htmlUrl": pr.get('html_url'),
                    "createdAt": pr.get('created_at'),
                })
        except Exception as e:
            print(f"Error fetching PRs for {repo_name}: {e}")

    await save_github_data(user.id, repos_list, commits_list, prs_list)
    await FastAPICache.clear()  # stats/activity are cached for 5 min; don't show pre-sync numbers

    return {
        "status": "success",
        "repositories_synced": len(repos_list),
        "commits_synced": await db.gitcommit.count(where={'userId': user.id}),
        "prs_synced": await db.gitpullrequest.count(where={'userId': user.id}),
    }


# User Stats
@app.get("/stats")
@cache(expire=300)
async def get_user_stats(clerk_user_id: str = Depends(current_user_id)):
    user = await db.user.find_unique(where={'clerkId': clerk_user_id})
    if not user:
        return {"total_commits": 0, "total_repos": 0, "total_prs": 0, "languages": {}, "pr_merge_rate": 0}

    where = {'userId': user.id}
    total_commits = await db.gitcommit.count(where=where)
    total_repos = await db.repo.count(where=where)
    total_prs = await db.gitpullrequest.count(where=where)
    merged_prs = await db.gitpullrequest.count(where={**where, 'mergedAt': {'not': None}})
    pr_merge_rate = round((merged_prs / total_prs) * 100, 1) if total_prs > 0 else 0

    lang_groups = await db.repo.group_by(['language'], where={**where, 'language': {'not': None}}, count=True)
    languages = {g['language']: g['_count']['_all'] for g in lang_groups}

    # Productivity score (0-100)
    # Weighting: Commits (0.5 pts), Merged PRs (5 pts), Repos (2 pts)
    productivity_score = min(100, (total_commits * 0.5) + (merged_prs * 5) + (total_repos * 2))

    return {
        "total_commits": total_commits,
        "total_repos": total_repos,
        "total_prs": total_prs,
        "merged_prs": merged_prs,
        "pr_merge_rate": pr_merge_rate,
        "languages": languages,
        "productivity_score": round(productivity_score, 1)
    }


# Coding DNA: when this developer actually codes, in their own timezone
@app.get("/dna")
@cache(expire=300)
async def get_coding_dna(tz: str = "UTC", clerk_user_id: str = Depends(current_user_id)):
    try:
        ZoneInfo(tz)  # only real IANA names reach Postgres
    except (ZoneInfoNotFoundError, ValueError):
        tz = "UTC"
    user = await db.user.find_unique(where={'clerkId': clerk_user_id})
    if not user:
        return coding_dna([])
    # "date" is stored as UTC without a zone: tag it UTC, then convert to the user's local time
    rows = await db.query_raw(
        '''SELECT to_char(l.t, 'YYYY-MM-DD') AS day, EXTRACT(hour FROM l.t)::int AS hour, count(*)::int AS n
           FROM (SELECT ("date" AT TIME ZONE 'UTC') AT TIME ZONE $2 AS t
                 FROM "GitCommit" WHERE "userId" = $1) l
           GROUP BY day, hour''',
        user.id, tz,
    )
    return {**coding_dna([(datetime.strptime(r['day'], '%Y-%m-%d').date(), r['hour'], r['n']) for r in rows]), "tz": tz}


# User Activity (last 30 days commit heatmap)
@app.get("/activity")
@cache(expire=300)
async def get_user_activity(clerk_user_id: str = Depends(current_user_id)):
    user = await db.user.find_unique(where={'clerkId': clerk_user_id})
    if not user:
        return []

    return await daily_commits(user.id)


# Repository-specific Activity (last 30 days commit heatmap)
@app.get("/activity/{repo_name:path}")
@cache(expire=300)
async def get_repo_activity(repo_name: str, clerk_user_id: str = Depends(current_user_id)):
    user = await db.user.find_unique(where={'clerkId': clerk_user_id})
    if not user:
        return []

    return await daily_commits(user.id, repo_name)


@app.post("/sync-user")
async def sync_user(user: UserCreate, clerk_user_id: str = Depends(current_user_id)):
    return await db.user.upsert(
        where={'clerkId': clerk_user_id},
        data={
            'create': {
                'clerkId': clerk_user_id,
                'email': user.email,
                'name': user.name,
                'avatarUrl': user.avatarUrl
            },
            'update': {
                'email': user.email,
                'name': user.name,
                'avatarUrl': user.avatarUrl
            }
        }
    )

@app.get("/repos")
async def get_repos(clerk_user_id: str = Depends(current_user_id)):
    user = await db.user.find_unique(where={'clerkId': clerk_user_id})
    if not user:
        return []
    return await db.repo.find_many(where={'userId': user.id}, order={'updatedAt': 'desc'})


# AI Insight Generation
@app.post("/generate-insight")
@limiter.limit("3/minute")
async def generate_insights(request: Request, force_refresh: bool = False, clerk_user_id: str = Depends(current_user_id)):
    user = await db.user.find_unique(where={'clerkId': clerk_user_id})
    if not user:
        raise HTTPException(status_code=404, detail="User not found")

    recent_commits = await db.gitcommit.count(where={'userId': user.id, 'date': {'gte': days_ago(30)}})
    total_repos = await db.repo.count(where={'userId': user.id})

    # Caching logic: check if we have a recent insight (last 24 hours)
    if not force_refresh:
        latest_insight = await db.insight.find_first(
            where={'userId': user.id},
            order={'createdAt': 'desc'}
        )
        if latest_insight:
            time_diff = datetime.now() - latest_insight.createdAt.replace(tzinfo=None)
            if time_diff < timedelta(days=7):
                return {
                    "insight": latest_insight.content, 
                    "cached": True,
                    "cached_at": latest_insight.createdAt.isoformat()
                }

    if not GEMINI_API_KEY:
        content = "AI Insights not configured. Set GEMINI_API_KEY in backend .env to generate live neural analysis."
        await db.insight.create(data={'content': content, 'userId': user.id})
        return {"insight": content}

    dev_name = user.name if user.name else "the developer"
    prompt = (
        f"Write a simple, crisp, and highly professional 2-3 sentence productivity report summarizing this GitHub activity for {dev_name}: "
        f"{recent_commits} commits across {total_repos} repositories in 30 days. "
        f"Speak directly to the developer data. Do not start with '{dev_name}' or explicitly repeat their name. "
        f"Sound like a senior engineer giving a quick, encouraging performance review. Do not use sci-fi, robotic, or overly flowery language."
    )

    try:
        model = genai.GenerativeModel('gemini-2.5-flash')
        response = model.generate_content(prompt)
        content = response.text.replace("\n", " ").strip()
        
        # Replace the old record (Maintain only one latest report per user)
        # We do this by deleting any existing insights for the user first
        await db.insight.delete_many(where={'userId': user.id})
        await db.insight.create(data={'content': content, 'userId': user.id})
        
        return {"insight": content, "cached": False}
    except Exception as e:
        print(f"Error generating insight: {e}")
        return {"insight": "Live delta streams detected. Neural analysis temporarily offline."}


# Repo-Specific AI Insight Generation (Returns on-the-fly analysis)
@app.post("/generate-repo-insight")
@limiter.limit("5/minute")
async def generate_repo_insights(request: Request, repo_name: str, clerk_user_id: str = Depends(current_user_id)):
    user = await db.user.find_unique(where={'clerkId': clerk_user_id})
    if not user:
        raise HTTPException(status_code=404, detail="User not found")

    if not GEMINI_API_KEY:
        return {"insight": "AI Insights not configured. Set GEMINI_API_KEY in backend .env to enable analysis."}

    in_repo = {'userId': user.id, 'repo': {'is': {'OR': [{'name': repo_name}, {'fullName': repo_name}]}}}
    repo_commits = await db.gitcommit.count(where=in_repo)
    recent_commits = await db.gitcommit.count(where={**in_repo, 'date': {'gte': days_ago(30)}})

    dev_name = user.name if user.name else "this developer"
    
    prompt = (
        f"Write a very brief, concise, and professional 2-3 sentence insight about {dev_name}'s recent work on the repository '{repo_name}'. "
        f"They made {recent_commits} commits in the last 30 days out of {repo_commits} total commits. "
        f"Speak directly to the data. Keep it highly analytical, encouraging, and sound like a senior engineer reviewing their specific repository contribution. "
        f"Do not start with their name. No robotic or overly flowery language."
    )

    try:
        model = genai.GenerativeModel('gemini-2.5-flash')
        response = model.generate_content(prompt)
        content = response.text.replace("\n", " ").strip()
        return {"insight": content}
    except Exception as e:
        print(f"Error generating repo insight: {e}")
        return {"insight": "Unable to generate insight at this time. Delta stream offline."}


@app.get("/insight")
async def get_insight(clerk_user_id: str = Depends(current_user_id)):
    user = await db.user.find_unique(where={'clerkId': clerk_user_id})
    if not user:
        return {"insight": None}

    latest_insight = await db.insight.find_first(
        where={'userId': user.id},
        order={'createdAt': 'desc'}
    )
    if latest_insight:
        return {"insight": latest_insight.content}
    return {"insight": None}
