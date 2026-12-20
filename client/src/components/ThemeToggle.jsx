import { toggleTheme, useTheme } from '../theme.js';

export default function ThemeToggle() {
  const theme = useTheme();
  return (
    <button type="button" className="button button-quiet" onClick={toggleTheme}>
      {theme === 'dark' ? 'Light mode' : 'Dark mode'}
    </button>
  );
}
