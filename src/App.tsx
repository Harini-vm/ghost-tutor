import { useCallback, useEffect, useState } from 'react';
import { Desktop, Window } from './ui/desktop';
import { InsertDisc } from './ui/features/insert-disc';
import { Seance } from './ui/features/seance';
import { listDiscs } from './core/disc';
import type { Disc } from './core/disc';

export function DiscList({ discs, onOpen }: { discs: Disc[]; onOpen?: (disc: Disc) => void }) {
  if (discs.length === 0) return <p>No discs yet.</p>;
  return (
    <ul>
      {discs.map((d) => (
        <li key={d.id}>
          <button type="button" onClick={() => onOpen?.(d)} aria-label={`Open séance for ${d.name}`}>
            <strong>{d.name}</strong>
          </button>{' '}
          — {d.subject} ({d.files.length} {d.files.length === 1 ? 'file' : 'files'})
        </li>
      ))}
    </ul>
  );
}

export function App() {
  const [discs, setDiscs] = useState<Disc[]>([]);
  const [seanceDisc, setSeanceDisc] = useState<Disc | null>(null);

  const refresh = useCallback(() => {
    listDiscs().then(setDiscs, () => undefined);
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  return (
    <Desktop>
      <Window title="My Discs" titleId="my-discs-title">
        <DiscList discs={discs} onOpen={setSeanceDisc} />
      </Window>
      {seanceDisc && (
        <Window
          title={`Séance: ${seanceDisc.name}`}
          titleId="seance-title"
          onClose={() => setSeanceDisc(null)}
        >
          <Seance key={seanceDisc.id} discId={seanceDisc.id} />
        </Window>
      )}
      <Window title="Insert Disc" titleId="insert-disc-title">
        <InsertDisc onDiscsChanged={refresh} />
      </Window>
    </Desktop>
  );
}
