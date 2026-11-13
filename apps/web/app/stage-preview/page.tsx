import { Barlow, Big_Shoulders } from 'next/font/google';
import { notFound } from 'next/navigation';
import { StagePreview } from './stage-preview';

const bigShoulders = Big_Shoulders({ subsets: ['latin'], variable: '--font-big-shoulders', display: 'swap' });
const barlow = Barlow({ subsets: ['latin'], weight: ['500', '600', '700'], variable: '--font-barlow', display: 'swap' });

export const metadata = { title: 'Stage preview', robots: { index: false } };

/// Development only: every audience-stage event, fired by hand against fake data.
export default function StagePreviewPage() {
  if (process.env.NODE_ENV === 'production') notFound();
  return (
    <div className={`${bigShoulders.variable} ${barlow.variable}`}>
      <StagePreview />
    </div>
  );
}
