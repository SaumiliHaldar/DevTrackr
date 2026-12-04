"""Copy legacy JSON rows (Repository/Commit/PullRequest) into the normalized tables.
Safe to re-run: repos upsert, commits skip duplicates, PRs are replaced.
Run once more right after deploying the new backend, then the legacy tables can be dropped."""
import asyncio
from app import db, save_github_data


async def main():
    await db.connect()
    users = await db.user.find_many(include={'repositories': True, 'commits': True, 'pullRequests': True})
    for u in users:
        if not u.repositories:  # never synced; an empty repo list would wipe their rows
            continue
        await save_github_data(
            u.id,
            u.repositories.repositoriesData,
            u.commits.commitsData if u.commits else [],
            u.pullRequests.pullRequestsData if u.pullRequests else [],
        )
        counts = [await t.count(where={'userId': u.id}) for t in (db.repo, db.gitcommit, db.gitpullrequest)]
        legacy = [len(u.repositories.repositoriesData), len(u.commits.commitsData if u.commits else []),
                  len(u.pullRequests.pullRequestsData if u.pullRequests else [])]
        print(f"{u.email}: repos/commits/prs legacy={legacy} normalized={counts}")
    await db.disconnect()


if __name__ == '__main__':
    asyncio.run(main())
