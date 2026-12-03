import { useCallback, useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import {
  BootScreen,
  ConfirmDialog,
  DEFAULT_WINDOW_SIZE,
  Desktop,
  Window,
  hasSeenBoot,
  markBootSeen,
  useWindowManager,
} from './ui/desktop';
import type { DesktopIconItem, WindowSize } from './ui/desktop';
import { AboutIcon, DemoDiscIcon, InsertDiscIcon, MyDiscsIcon } from './ui/desktop/DesktopIcons';
import { DemoDiscButton, InsertDisc, useDemoDisc } from './ui/features/insert-disc';
import { Seance } from './ui/features/seance';
import { WelcomeScreen, hasSeenWelcome, markWelcomeSeen } from './ui/three';
import { deleteDisc, listDiscs } from './core/disc';
import type { Disc } from './core/disc';
import styles from './app.module.css';

export const LIST_ERROR =
  "Your discs couldn't be loaded. Close other Ghost Tutor tabs, then reload the page.";

const MY_DISCS = { id: 'my-discs', title: 'My Discs' };
const INSERT_DISC = { id: 'insert-disc', title: 'Insert Disc' };
const ABOUT = { id: 'about', title: 'About' };
const SEANCE_PREFIX = 'seance:';

type Stage = 'boot' | 'welcome' | 'desktop';

/** Preferred window sizes. The first window opens centred; the Séance is the roomiest. */
const SEANCE_SIZE: WindowSize = { width: 560, height: 480 };
const WINDOW_SIZES: Record<string, WindowSize> = {
  [MY_DISCS.id]: { width: 600, height: 380 },
  [INSERT_DISC.id]: { width: 560, height: 440 },
  [ABOUT.id]: { width: 480, height: 300 },
};
function sizeFor(id: string): WindowSize {
  if (id.startsWith(SEANCE_PREFIX)) return SEANCE_SIZE;
  return WINDOW_SIZES[id] ?? DEFAULT_WINDOW_SIZE;
}

/** localStorage key set when the user turns the decorative CRT effects off. */
const EFFECTS_OFF_KEY = 'ghost-effects-off';

const seanceWindow = (disc: Disc): { id: string; title: string } => ({
  id: `${SEANCE_PREFIX}${disc.id}`,
  title: `Séance: ${disc.name}`,
});

export function DiscList({
  discs,
  onOpen,
  onDelete,
}: {
  discs: Disc[];
  onOpen?: (disc: Disc) => void;
  onDelete?: (disc: Disc) => void;
}) {
  if (discs.length === 0) return <p>No discs yet. Load the demo disc or choose Start, then Insert Disc.</p>;
  return (
    <ul className={styles.discs}>
      {discs.map((d) => (
        <li key={d.id} className={styles.disc}>
          <button
            type="button"
            className={styles.discName}
            onClick={() => onOpen?.(d)}
            aria-label={`Open séance for ${d.name}`}
          >
            {d.name}
          </button>
          <span className={styles.discMeta}>
            — {d.subject} ({d.files.length} {d.files.length === 1 ? 'file' : 'files'})
          </span>
          {onDelete && (
            <button
              type="button"
              className={styles.button}
              onClick={() => onDelete(d)}
              aria-label={`Delete disc ${d.name}`}
            >
              Delete
            </button>
          )}
        </li>
      ))}
    </ul>
  );
}

function About() {
  return (
    <div className={styles.about}>
      <p>
        <strong>GhostOS 95</strong> is the desktop for Ghost Tutor, an offline study tutor that runs entirely in your
        browser.
      </p>
      <p>Your notes, chats and quiz data stay on this device. Nothing is sent anywhere.</p>
      <p>Answers come only from your notes, with sources. If your notes do not cover a question, the spirits are silent.</p>
    </div>
  );
}

export function App() {
  const wm = useWindowManager([MY_DISCS], sizeFor);
  const [discs, setDiscs] = useState<Disc[]>([]);
  const [listError, setListError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [pendingDelete, setPendingDelete] = useState<Disc | null>(null);
  const [effects, setEffects] = useState(() => {
    try {
      return localStorage.getItem(EFFECTS_OFF_KEY) === null;
    } catch {
      return true;
    }
  });
  const [stage, setStage] = useState<Stage>(() => (!hasSeenBoot() ? 'boot' : !hasSeenWelcome() ? 'welcome' : 'desktop'));

  const refresh = useCallback(
    () =>
      listDiscs().then(
        (list) => {
          setDiscs(list);
          setListError(null);
        },
        () => setListError(LIST_ERROR),
      ),
    [],
  );

  useEffect(() => {
    void refresh();
  }, [refresh]);

  function openSeance(disc: Disc): void {
    const w = seanceWindow(disc);
    wm.open(w.id, w.title);
  }

  const demo = useDemoDisc((disc) => {
    void refresh();
    openSeance(disc);
  });

  function enterDesktop(): void {
    setStage('desktop');
    wm.activate(MY_DISCS.id);
  }

  async function confirmDelete(): Promise<void> {
    const disc = pendingDelete;
    if (!disc) return;
    setPendingDelete(null);
    try {
      await deleteDisc(disc.id);
      wm.close(seanceWindow(disc).id);
      setActionError(null);
      await refresh();
      wm.activate(MY_DISCS.id);
    } catch {
      setActionError(`"${disc.name}" couldn't be deleted. Nothing was removed, so please try again.`);
    }
  }

  function content(id: string): ReactNode {
    if (id === MY_DISCS.id) {
      return (
        <>
          <div className={styles.toolbar}>
            <DemoDiscButton demo={demo} />
            <button type="button" className={styles.button} onClick={() => wm.open(INSERT_DISC.id, INSERT_DISC.title)}>
              Insert disc
            </button>
          </div>
          {listError && (
            <p role="alert" className={styles.error}>
              {listError}
            </p>
          )}
          {actionError && (
            <p role="alert" className={styles.error}>
              {actionError}
            </p>
          )}
          {!listError && <DiscList discs={discs} onOpen={openSeance} onDelete={setPendingDelete} />}
        </>
      );
    }
    if (id === INSERT_DISC.id) return <InsertDisc onDiscsChanged={() => void refresh()} />;
    if (id === ABOUT.id) return <About />;
    if (id.startsWith(SEANCE_PREFIX)) {
      const discId = id.slice(SEANCE_PREFIX.length);
      return <Seance key={discId} discId={discId} />;
    }
    return null;
  }

  function toggleEffects(): void {
    const next = !effects;
    setEffects(next);
    try {
      if (next) localStorage.removeItem(EFFECTS_OFF_KEY);
      else localStorage.setItem(EFFECTS_OFF_KEY, '1');
    } catch {
      // Storage unavailable: the choice lasts for this visit only.
    }
  }

  const icons: DesktopIconItem[] = [
    { id: INSERT_DISC.id, label: 'Insert Disc', icon: InsertDiscIcon, onOpen: () => wm.open(INSERT_DISC.id, INSERT_DISC.title) },
    { id: MY_DISCS.id, label: 'My Discs', icon: MyDiscsIcon, onOpen: () => wm.open(MY_DISCS.id, MY_DISCS.title) },
    {
      id: 'demo-disc',
      label: 'Demo Disc',
      icon: DemoDiscIcon,
      onOpen: () => {
        // Show progress in My Discs while the demo loads; it opens its Séance when done.
        wm.open(MY_DISCS.id, MY_DISCS.title);
        void demo.load();
      },
    },
    { id: ABOUT.id, label: 'About', icon: AboutIcon, onOpen: () => wm.open(ABOUT.id, ABOUT.title) },
  ];

  return (
    <>
      <div inert={stage !== 'desktop' || pendingDelete !== null}>
        <Desktop
          windows={wm.windows}
          activeId={wm.activeId}
          onActivate={wm.activate}
          icons={icons}
          effects={effects}
          onToggleEffects={toggleEffects}
          startItems={[
            { id: INSERT_DISC.id, label: 'Insert Disc', onSelect: () => wm.open(INSERT_DISC.id, INSERT_DISC.title) },
            { id: MY_DISCS.id, label: 'My Discs', onSelect: () => wm.open(MY_DISCS.id, MY_DISCS.title) },
            { id: ABOUT.id, label: 'About', onSelect: () => wm.open(ABOUT.id, ABOUT.title) },
          ]}
        >
          {wm.windows.map((w) => (
            <Window
              key={w.id}
              id={w.id}
              title={w.title}
              width={w.width}
              height={w.height}
              fill={w.id.startsWith(SEANCE_PREFIX)}
              x={w.x}
              y={w.y}
              z={w.z}
              active={w.id === wm.activeId}
              onClose={() => wm.close(w.id)}
              onFocus={() => wm.raise(w.id)}
              onMove={(x, y) => wm.move(w.id, x, y)}
            >
              {content(w.id)}
            </Window>
          ))}
        </Desktop>
      </div>
      {pendingDelete && (
        <ConfirmDialog
          title="Delete this disc?"
          message={`"${pendingDelete.name}" and everything on it will be erased from this device: its notes, search index and chat history. This cannot be undone.`}
          confirmLabel="Delete disc"
          onConfirm={() => void confirmDelete()}
          onCancel={() => setPendingDelete(null)}
        />
      )}
      {stage === 'boot' && (
        <BootScreen
          onDone={() => {
            markBootSeen();
            if (hasSeenWelcome()) enterDesktop();
            else setStage('welcome');
          }}
        />
      )}
      {stage === 'welcome' && (
        <WelcomeScreen
          onEnter={() => {
            markWelcomeSeen();
            enterDesktop();
          }}
          onTryDemo={() => {
            markWelcomeSeen();
            enterDesktop();
            void demo.load();
          }}
        />
      )}
    </>
  );
}
