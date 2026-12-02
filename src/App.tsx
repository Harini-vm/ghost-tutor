import { Desktop, Window } from './ui/desktop';

export function App() {
  return (
    <Desktop>
      <Window title="My Discs" titleId="my-discs-title">
        <p>No discs yet.</p>
      </Window>
    </Desktop>
  );
}
