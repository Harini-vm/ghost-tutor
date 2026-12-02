import { Desktop, Window } from './ui/desktop';
import { InsertDisc } from './ui/features/insert-disc';

export function App() {
  return (
    <Desktop>
      <Window title="My Discs" titleId="my-discs-title">
        <p>No discs yet.</p>
      </Window>
      <Window title="Insert Disc" titleId="insert-disc-title">
        <InsertDisc />
      </Window>
    </Desktop>
  );
}
