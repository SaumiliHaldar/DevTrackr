import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { useClerk, useUser } from '@clerk/clerk-react';
import { Link } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';

const API_BASE = import.meta.env.VITE_API_BASE || 'http://localhost:8000';

interface UserMenuProps {
  /** 'nav' = avatar trigger. 'sidebar' = full-width row trigger with name. */
  variant?: 'nav' | 'sidebar';
}

type Stats = { total_repos: number; total_commits: number; total_prs: number };

const Chevron = () => (
  <svg className="w-3.5 h-3.5 ml-auto opacity-30 group-hover:opacity-100 group-hover:translate-x-0.5 transition-all" fill="none" stroke="currentColor" viewBox="0 0 24 24">
    <path strokeLinecap="square" strokeWidth={2.5} d="M9 6l6 6-6 6" />
  </svg>
);

const UserMenu: React.FC<UserMenuProps> = ({ variant = 'nav' }) => {
  const { user } = useUser();
  const { signOut } = useClerk();
  const [open, setOpen] = useState(false);
  const [stats, setStats] = useState<Stats | null>(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('keydown', onKey);
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = '';
    };
  }, [open]);

  // Fetch once, on first open
  useEffect(() => {
    if (!open || stats || !user) return;
    fetch(`${API_BASE}/stats/${user.id}`)
      .then(r => (r.ok ? r.json() : null))
      .then(d => d && setStats(d))
      .catch(() => {});
  }, [open, stats, user]);

  if (!user) return null;

  const github = user.externalAccounts.find(a => a.provider === 'github')?.username || user.username;
  const name = user.fullName || github || 'Developer';
  const email = user.primaryEmailAddress?.emailAddress;
  const isSidebar = variant === 'sidebar';
  const close = () => setOpen(false);

  const links = [
    { to: '/dashboard', label: 'Overview', num: '01' },
    { to: '/dashboard/repositories', label: 'Repositories', num: '02' },
    { to: '/dashboard/analytics', label: 'Analytics', num: '03' },
  ];

  const row = 'group flex items-center gap-4 w-full px-6 py-3.5 text-xs font-bold uppercase tracking-widest text-black/70 hover:bg-black hover:text-white transition-colors text-left';
  const num = 'text-[10px] font-black opacity-40 w-4';

  return (
    <>
      <button
        onClick={() => setOpen(true)}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label="Open profile"
        className={isSidebar
          ? 'flex items-center gap-3 w-full p-1.5 -m-1.5 hover:bg-black/5 transition-colors text-left'
          : 'block hover:opacity-80 transition-opacity focus-visible:outline-2 focus-visible:outline-black focus-visible:outline-offset-2'}
      >
        <img src={user.imageUrl} alt="" className={`${isSidebar ? 'w-8 h-8' : 'w-9 h-9'} object-cover border border-black shrink-0`} />
        {isSidebar && (
          <span className="flex flex-col min-w-0 flex-1">
            <span className="text-sm font-bold truncate">{name}</span>
            <span className="text-xs text-muted-foreground uppercase tracking-wide font-semibold">Developer</span>
          </span>
        )}
      </button>

      {/* Portal: escape the nav's backdrop-blur / sidebar transform containing blocks */}
      {createPortal(
        <AnimatePresence>
          {open && (
            <>
              <motion.div
                key="backdrop"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                onClick={close}
                className="fixed inset-0 z-[90] bg-black/40 backdrop-blur-[2px]"
              />
              <motion.aside
                key="drawer"
                role="dialog"
                aria-modal="true"
                aria-label="Profile"
                initial={{ x: '100%' }}
                animate={{ x: 0 }}
                exit={{ x: '100%' }}
                transition={{ type: 'spring', stiffness: 380, damping: 40 }}
                className="fixed top-0 right-0 z-[100] h-[100dvh] w-full sm:w-[400px] bg-white border-l border-black flex flex-col text-black"
              >
                {/* Header */}
                <div className="h-16 px-6 flex items-center justify-between border-b border-black/8 shrink-0">
                  <span className="text-[10px] font-black uppercase tracking-[0.2em] text-black/40">Profile</span>
                  <button onClick={close} aria-label="Close profile" className="p-1.5 -mr-1.5 hover:bg-black hover:text-white transition-colors">
                    <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="square" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                    </svg>
                  </button>
                </div>

                <div className="flex-1 overflow-y-auto">
                  {/* Identity */}
                  <div className="px-6 py-7 flex items-center gap-5">
                    <img src={user.imageUrl} alt="" className="w-20 h-20 object-cover border border-black shadow-[4px_4px_0_0_#000] shrink-0" />
                    <div className="min-w-0">
                      <p className="text-lg font-black uppercase tracking-tight leading-tight truncate">{name}</p>
                      {email && <p className="text-xs text-black/50 truncate mt-1">{email}</p>}
                      <Link
                        to="/dashboard/settings"
                        onClick={close}
                        className="inline-block mt-2.5 text-[10px] font-black uppercase tracking-widest border-b border-black pb-0.5 hover:opacity-60 transition-opacity"
                      >
                        Edit profile →
                      </Link>
                    </div>
                  </div>

                  {/* Activity */}
                  <div className="px-6 pb-7">
                    <div className="flex items-baseline justify-between mb-3">
                      <span className="text-xs font-black uppercase tracking-widest">Your activity</span>
                      <span className="text-[10px] font-bold uppercase tracking-widest text-black/35">All time</span>
                    </div>
                    <div className="grid grid-cols-3 border border-black">
                      {([
                        ['Repos', stats?.total_repos],
                        ['Commits', stats?.total_commits],
                        ['PRs', stats?.total_prs],
                      ] as const).map(([label, value], i) => (
                        <div key={label} className={`py-4 text-center ${i < 2 ? 'border-r border-black' : ''}`}>
                          <div className="text-2xl font-black tracking-tight tabular-nums">{value ?? '—'}</div>
                          <div className="text-[10px] font-bold uppercase tracking-widest text-black/45 mt-0.5">{label}</div>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Navigation */}
                  <nav className="border-t border-black/8 py-2">
                    {links.map(l => (
                      <Link key={l.to} to={l.to} onClick={close} className={row}>
                        <span className={num}>{l.num}</span>{l.label}<Chevron />
                      </Link>
                    ))}
                    {github && (
                      <a href={`https://github.com/${github}`} target="_blank" rel="noreferrer" className={row}>
                        <span className={num}>04</span>GitHub @{github}<span className="ml-auto opacity-40 group-hover:opacity-100">↗</span>
                      </a>
                    )}
                    <Link to="/dashboard/settings" onClick={close} className={row}>
                      <span className={num}>05</span>Account settings<Chevron />
                    </Link>
                  </nav>
                </div>

                {/* Footer */}
                <div className="border-t border-black shrink-0">
                  <button
                    onClick={() => signOut({ redirectUrl: '/' })}
                    className="flex items-center gap-4 w-full px-6 py-4 text-xs font-black uppercase tracking-widest text-red-600 hover:bg-red-600 hover:text-white transition-colors"
                  >
                    <span className="w-4">→</span>Sign out
                  </button>
                </div>
              </motion.aside>
            </>
          )}
        </AnimatePresence>,
        document.body
      )}
    </>
  );
};

export default UserMenu;
