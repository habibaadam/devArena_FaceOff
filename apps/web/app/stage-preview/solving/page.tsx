import { notFound } from 'next/navigation';
import { SolvingPreview } from './solving-preview';

export const metadata = { title: 'Now open preview', robots: { index: false } };

/// Development only: the "Now open" scene against fake data that changes by itself.
export default function SolvingPreviewPage() {
  if (process.env.NODE_ENV === 'production') notFound();
  return <SolvingPreview />;
}
