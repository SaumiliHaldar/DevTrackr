import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useClerk, useUser } from '@clerk/clerk-react';
import { Link } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { useApi } from './api';
import DevCard, { type Dna } from './DevCard';
import { cardToPng, canCopyImage, canShareFiles } from './cardExport';

interface UserMenuProps {
  /** 'nav' = avatar trigger. 'sidebar' = full-width row trigger with name. */
  variant?: 'nav' | 'sidebar';
}

const UserMenu: React.FC<UserMenuProps> = ({ variant = 'nav' }) => {
  const { user } = useUser();
  const { signOut } = useClerk();
  const api = useApi();
  const [open, setOpen] = useState(false);
  const [dna, setDna] = useState<Dna | null>(null);
  const [status, setStatus] = useState<{ on: string; msg: string } | null>(null); // feedback shown on the clicked button
  const cardRef = useRef<SVGSVGElement>(null);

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
    if (!open || dna || !user) return;
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    api(`/dna?tz=${encodeURIComponent(tz)}`)
      .then(r => (r.ok ? r.json() : null))
      .then(d => d && setDna(d))
      .catch(() => {});
  }, [open, dna, user, api]);

  if (!user) return null;

  const github = user.externalAccounts.find(a => a.provider === 'github')?.username || user.username;
  const name = user.fullName || github || 'Developer';
  const isSidebar = variant === 'sidebar';
  const close = () => setOpen(false);
  const fileName = `devtrackr-${github || 'dev'}-id.png`;

  const flash = (on: string, msg: string) => { setStatus({ on, msg }); setTimeout(() => setStatus(null), 2000); };
  const label = (on: string, text: string) => (status?.on === on ? status.msg : text);
  const png = () => cardToPng(cardRef.current!);

  const download = async () => {
    try {
      const url = URL.createObjectURL(await png());
      const a = Object.assign(document.createElement('a'), { href: url, download: fileName });
      a.click();
      URL.revokeObjectURL(url);
      flash('download', 'Saved ✓');
    } catch { flash('download', 'Failed'); }
  };
  const copy = async () => {
    try {
      // Pass the promise, not the blob: Safari needs write() called inside the click
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': png() })]);
      flash('copy', 'Copied ✓');
    } catch { flash('copy', 'Failed'); }
  };
  const share = async () => {
    try {
      const file = new File([await png()], fileName, { type: 'image/png' });
      await navigator.share({ files: [file], title: `${name} · Dev ID`, text: `My coding DNA: ${dna?.persona} on DevTrackr` });
    } catch (e) {
      if ((e as Error).name !== 'AbortError') flash('share', 'Failed');
    }
  };

  const btn = 'flex-1 py-2.5 border border-black text-[10px] font-black uppercase tracking-widest hover:bg-black hover:text-white transition-colors disabled:opacity-30 disabled:hover:bg-transparent disabled:hover:text-black';

  const row = 'group flex items-center gap-4 w-full px-6 py-2.5 text-xs font-bold uppercase tracking-widest text-black/70 hover:bg-black hover:text-white transition-colors text-left';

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
                <div className="h-14 px-6 flex items-center justify-between border-b border-black/8 shrink-0">
                  <span className="text-[10px] font-black uppercase tracking-[0.2em] text-black/40">Profile</span>
                  <button onClick={close} aria-label="Close profile" className="p-1.5 -mr-1.5 hover:bg-black hover:text-white transition-colors">
                    <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="square" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                    </svg>
                  </button>
                </div>

                <div className="flex-1 overflow-y-auto px-6 py-4 flex flex-col gap-4">
                  {/* The card */}
                  <motion.div
                    initial={{ rotate: -3, y: 24, opacity: 0 }}
                    animate={{ rotate: 0, y: 0, opacity: 1 }}
                    transition={{ type: 'spring', stiffness: 220, damping: 18, delay: 0.1 }}
                    className="shadow-[6px_6px_0_0_#000]"
                  >
                    {dna ? (
                      <DevCard ref={cardRef} dna={dna} name={name} handle={github} avatarUrl={user.imageUrl} issued={user.createdAt} />
                    ) : (
                      <div className="aspect-[4/5] bg-black/5 animate-pulse border border-black" />
                    )}
                  </motion.div>

                  {/* Share */}
                  <div className="flex gap-2">
                    <button onClick={download} disabled={!dna} className={btn}>{label('download', 'Download')}</button>
                    {canCopyImage() && <button onClick={copy} disabled={!dna} className={btn}>{label('copy', 'Copy image')}</button>}
                    {canShareFiles() && <button onClick={share} disabled={!dna} className={btn}>{label('share', 'Share')}</button>}
                  </div>
                  <span className="sr-only" aria-live="polite">{status?.msg}</span>
                </div>

                <nav className="border-t border-black/8 py-0.5 shrink-0">
                  <Link to="/dashboard/settings" onClick={close} className={row}>
                    Edit profile<span className="ml-auto opacity-40 group-hover:opacity-100">→</span>
                  </Link>
                  {github && (
                    <a href={`https://github.com/${github}`} target="_blank" rel="noreferrer" className={row}>
                      GitHub @{github}<span className="ml-auto opacity-40 group-hover:opacity-100">↗</span>
                    </a>
                  )}
                </nav>

                {/* Footer */}
                <div className="border-t border-black shrink-0">
                  <button
                    onClick={() => signOut({ redirectUrl: '/' })}
                    className="flex items-center gap-4 w-full px-6 py-3.5 text-xs font-black uppercase tracking-widest text-red-600 hover:bg-red-600 hover:text-white transition-colors"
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
