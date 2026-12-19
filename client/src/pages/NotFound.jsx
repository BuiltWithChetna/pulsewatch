import { Link } from 'react-router-dom';
import { EmptyState } from '../components/Feedback.jsx';
import { usePageTitle } from '../hooks/usePageTitle.js';

export default function NotFound() {
  usePageTitle('Page not found');
  return (
    <EmptyState title="This page does not exist">
      <Link className="button" to="/">
        Go to the monitors
      </Link>
    </EmptyState>
  );
}
