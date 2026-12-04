import React, { useEffect, useRef, useState } from 'react';
import { useClerk, useUser } from '@clerk/clerk-react';

type ClerkUser = NonNullable<ReturnType<typeof useUser>['user']>;
type SessionWithActivitiesResource = Awaited<ReturnType<ClerkUser['getSessions']>>[number];

// Clerk throws { errors: [{ longMessage, message }] }
const errMsg = (e: unknown) => {
  const err = (e as { errors?: { longMessage?: string; message?: string }[] })?.errors?.[0];
  return err?.longMessage || err?.message || 'Something went wrong. Please try again.';
};

const Section: React.FC<{ num: string; title: string; desc: string; children: React.ReactNode; danger?: boolean }> = ({ num, title, desc, children, danger }) => (
  <section className={`bg-white border ${danger ? 'border-red-600/40' : 'border-black/8'} grid grid-cols-1 lg:grid-cols-[240px_1fr]`}>
    <div className={`p-6 border-b lg:border-b-0 lg:border-r ${danger ? 'border-red-600/20' : 'border-black/8'}`}>
      <span className={`text-[10px] font-black tracking-widest ${danger ? 'text-red-600/60' : 'text-black/30'}`}>{num}</span>
      <h2 className={`text-sm font-black uppercase tracking-wider mt-2 ${danger ? 'text-red-600' : ''}`}>{title}</h2>
      <p className="text-xs text-muted-foreground mt-1.5 leading-relaxed">{desc}</p>
    </div>
    <div className="p-6">{children}</div>
  </section>
);

const label = 'block text-[10px] font-black uppercase tracking-widest text-black/50 mb-2';
const input = 'w-full px-3.5 py-2.5 border border-black/12 bg-white text-sm font-medium outline-none focus:border-black transition-colors disabled:bg-zinc-50 disabled:text-black/40';
const btnPrimary = 'px-5 py-2.5 bg-black text-white text-xs font-black uppercase tracking-widest hover:bg-black/85 transition-colors disabled:opacity-40 disabled:cursor-not-allowed';
const btnGhost = 'shrink-0 whitespace-nowrap px-4 py-2 border border-black/15 text-xs font-black uppercase tracking-widest hover:border-black transition-colors disabled:opacity-40 disabled:cursor-not-allowed';

const Settings: React.FC = () => {
  const { user } = useUser();
  const { session: current, signOut } = useClerk();
  const fileRef = useRef<HTMLInputElement>(null);

  const [firstName, setFirstName] = useState(user?.firstName ?? '');
  const [lastName, setLastName] = useState(user?.lastName ?? '');
  const [saving, setSaving] = useState(false);
  const [photoBusy, setPhotoBusy] = useState(false);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);

  const [sessions, setSessions] = useState<SessionWithActivitiesResource[] | null>(null);
  const [confirm, setConfirm] = useState('');
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    user?.getSessions().then(setSessions).catch(() => setSessions([]));
  }, [user]);

  if (!user) return null;

  const flash = (ok: boolean, text: string) => {
    setNotice({ ok, text });
    setTimeout(() => setNotice(null), 3500);
  };

  const dirty = firstName.trim() !== (user.firstName ?? '') || lastName.trim() !== (user.lastName ?? '');

  const saveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const updated = await user.update({ firstName: firstName.trim(), lastName: lastName.trim() });
      setFirstName(updated.firstName ?? '');
      setLastName(updated.lastName ?? '');
      flash(true, 'Profile updated.');
    } catch (err) {
      flash(false, errMsg(err));
    } finally {
      setSaving(false);
    }
  };

  const setPhoto = async (file: File | null) => {
    if (file && !file.type.startsWith('image/')) return flash(false, 'Please choose an image file.');
    if (file && file.size > 10 * 1024 * 1024) return flash(false, 'Image must be under 10 MB.');
    setPhotoBusy(true);
    try {
      await user.setProfileImage({ file });
      flash(true, file ? 'Photo updated.' : 'Photo removed.');
    } catch (err) {
      flash(false, errMsg(err));
    } finally {
      setPhotoBusy(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const revoke = async (s: SessionWithActivitiesResource) => {
    try {
      await s.revoke();
      setSessions(list => list?.filter(x => x.id !== s.id) ?? null);
      flash(true, 'Session signed out.');
    } catch (err) {
      flash(false, errMsg(err));
    }
  };

  const deleteAccount = async () => {
    setDeleting(true);
    try {
      await user.delete();
      await signOut({ redirectUrl: '/' });
    } catch (err) {
      flash(false, errMsg(err));
      setDeleting(false);
    }
  };

  const github = user.externalAccounts.find(a => a.provider === 'github');

  return (
    <div className="w-full p-5 sm:p-8 max-w-screen-xl">
      {/* Page Header */}
      <header className="mb-8">
        <div className="flex items-center gap-2 text-xs text-muted-foreground uppercase tracking-widest font-semibold mb-1.5">
          <span>Workspace</span>
          <span className="opacity-30">/</span>
          <span className="text-black font-bold">Settings</span>
        </div>
        <h1 className="text-2xl sm:text-3xl font-black tracking-tight uppercase leading-none">Account Settings</h1>
      </header>

      <div className="flex flex-col gap-5">
        {/* Profile */}
        <Section num="01" title="Profile" desc="Your photo and name as they appear across DevTrackr.">
          <div className="flex items-center gap-5 mb-7">
            <img src={user.imageUrl} alt="" className={`w-20 h-20 object-cover border border-black shadow-[4px_4px_0_0_#000] ${photoBusy ? 'opacity-40' : ''}`} />
            <div className="flex flex-wrap gap-2">
              <input ref={fileRef} type="file" accept="image/*" hidden onChange={e => setPhoto(e.target.files?.[0] ?? null)} />
              <button type="button" onClick={() => fileRef.current?.click()} disabled={photoBusy} className={btnGhost}>
                {photoBusy ? 'Uploading…' : 'Upload photo'}
              </button>
              {user.hasImage && (
                <button type="button" onClick={() => setPhoto(null)} disabled={photoBusy} className={`${btnGhost} text-red-600`}>
                  Remove
                </button>
              )}
              <p className="w-full text-[11px] text-black/40">JPG, PNG or GIF. Max 10 MB.</p>
            </div>
          </div>

          <form onSubmit={saveProfile} className="grid sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="firstName" className={label}>First name</label>
              <input id="firstName" value={firstName} onChange={e => setFirstName(e.target.value)} className={input} autoComplete="given-name" />
            </div>
            <div>
              <label htmlFor="lastName" className={label}>Last name</label>
              <input id="lastName" value={lastName} onChange={e => setLastName(e.target.value)} className={input} autoComplete="family-name" />
            </div>
            <div className="sm:col-span-2 flex items-center justify-end gap-3 pt-2">
              {dirty && (
                <button type="button" onClick={() => { setFirstName(user.firstName ?? ''); setLastName(user.lastName ?? ''); }} className="text-xs font-bold uppercase tracking-widest text-black/50 hover:text-black">
                  Cancel
                </button>
              )}
              <button type="submit" disabled={!dirty || saving} className={btnPrimary}>
                {saving ? 'Saving…' : 'Save changes'}
              </button>
            </div>
          </form>
        </Section>

        {/* Email */}
        <Section num="02" title="Email" desc="Addresses linked to your account. Managed through your GitHub sign-in.">
          <ul className="divide-y divide-black/8 border border-black/8">
            {user.emailAddresses.map(e => (
              <li key={e.id} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 px-4 py-3">
                <span className="text-sm font-medium truncate min-w-0">{e.emailAddress}</span>
                <span className="flex flex-wrap justify-end gap-1.5 shrink-0">
                  {e.id === user.primaryEmailAddressId && <span className="px-2 py-0.5 bg-black text-white text-[10px] font-black uppercase tracking-widest">Primary</span>}
                  {e.verification?.status === 'verified' && <span className="px-2 py-0.5 border border-black/15 text-[10px] font-black uppercase tracking-widest text-black/50">Verified</span>}
                </span>
              </li>
            ))}
          </ul>
        </Section>

        {/* Connected accounts */}
        <Section num="03" title="Connected" desc="DevTrackr reads repositories and commits through this account.">
          {github ? (
            <div className="flex items-center justify-between gap-3 border border-black/8 px-4 py-3">
              <div className="flex items-center gap-3 min-w-0">
                <svg className="w-5 h-5 shrink-0" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
                  <path d="M12 .5C5.73.5.5 5.73.5 12a11.5 11.5 0 0 0 7.86 10.92c.58.1.79-.25.79-.56v-2c-3.2.7-3.87-1.37-3.87-1.37-.53-1.33-1.28-1.69-1.28-1.69-1.05-.72.08-.7.08-.7 1.16.08 1.77 1.19 1.77 1.19 1.03 1.77 2.7 1.26 3.36.96.1-.75.4-1.26.73-1.55-2.55-.29-5.24-1.28-5.24-5.68 0-1.26.45-2.28 1.19-3.09-.12-.29-.52-1.46.11-3.04 0 0 .97-.31 3.17 1.18a11 11 0 0 1 5.77 0c2.2-1.49 3.17-1.18 3.17-1.18.63 1.58.23 2.75.11 3.04.74.81 1.19 1.83 1.19 3.09 0 4.41-2.69 5.38-5.25 5.67.41.36.78 1.06.78 2.14v3.17c0 .31.21.67.8.56A11.5 11.5 0 0 0 23.5 12C23.5 5.73 18.27.5 12 .5Z" />
                </svg>
                <div className="min-w-0">
                  <p className="text-sm font-bold">GitHub</p>
                  <p className="text-xs text-black/50 truncate">@{github.username} · {github.emailAddress}</p>
                </div>
              </div>
              <a href={`https://github.com/${github.username}`} target="_blank" rel="noreferrer" className={btnGhost}>View ↗</a>
            </div>
          ) : (
            <p className="text-sm text-black/50">No GitHub account connected.</p>
          )}
        </Section>

        {/* Sessions */}
        <Section num="04" title="Sessions" desc="Devices currently signed in. Sign out any you don't recognise.">
          {!sessions ? (
            <p className="text-xs uppercase tracking-widest font-bold text-black/30">Loading…</p>
          ) : (
            <ul className="divide-y divide-black/8 border border-black/8">
              {sessions.map(s => {
                const a = s.latestActivity;
                const isCurrent = s.id === current?.id;
                return (
                  <li key={s.id} className="flex items-center justify-between gap-3 px-4 py-3">
                    <div className="min-w-0">
                      <p className="text-sm font-bold truncate">
                        {[a?.browserName, a?.deviceType || (a?.isMobile ? 'Mobile' : 'Desktop')].filter(Boolean).join(' · ')}
                        {isCurrent && <span className="ml-2 px-2 py-0.5 bg-black text-white text-[10px] font-black uppercase tracking-widest align-middle">This device</span>}
                      </p>
                      <p className="text-xs text-black/50 truncate">
                        {[a?.city, a?.country].filter(Boolean).join(', ') || 'Unknown location'} · Active {s.lastActiveAt.toLocaleDateString()}
                      </p>
                    </div>
                    {!isCurrent && <button onClick={() => revoke(s)} className={btnGhost}>Sign out</button>}
                  </li>
                );
              })}
            </ul>
          )}
        </Section>

        {/* Danger zone */}
        <Section num="05" title="Delete account" desc="Permanently removes your DevTrackr account. This cannot be undone." danger>
          <label htmlFor="confirmDelete" className={label}>Type <span className="text-red-600">DELETE</span> to confirm</label>
          <div className="flex flex-col sm:flex-row gap-3">
            <input id="confirmDelete" value={confirm} onChange={e => setConfirm(e.target.value)} className={`${input} sm:max-w-xs`} autoComplete="off" />
            <button
              onClick={deleteAccount}
              disabled={confirm !== 'DELETE' || deleting}
              className="px-5 py-2.5 bg-red-600 text-white text-xs font-black uppercase tracking-widest hover:bg-red-700 transition-colors disabled:opacity-30 disabled:cursor-not-allowed"
            >
              {deleting ? 'Deleting…' : 'Delete account'}
            </button>
          </div>
        </Section>
      </div>

      {/* Toast */}
      {notice && (
        <div role="status" className={`fixed bottom-5 right-5 z-[110] px-5 py-3 border text-xs font-black uppercase tracking-widest shadow-[4px_4px_0_0_#000] ${notice.ok ? 'bg-white border-black' : 'bg-red-600 text-white border-red-700'}`}>
          {notice.text}
        </div>
      )}
    </div>
  );
};

export default Settings;
