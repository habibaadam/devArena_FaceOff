import { Barlow, Big_Shoulders } from 'next/font/google';

// Loaded here rather than in the root layout so only the live stage downloads
// them. Big Shoulders (formerly Big Shoulders Display) is variable, so one file carries every weight the stage uses.
const bigShoulders = Big_Shoulders({
  subsets: ['latin'],
  variable: '--font-big-shoulders',
  display: 'swap',
});

const barlow = Barlow({
  subsets: ['latin'],
  weight: ['500', '600', '700'],
  variable: '--font-barlow',
  display: 'swap',
});

export default function LiveLayout({ children }: { children: React.ReactNode }) {
  return <div className={`${bigShoulders.variable} ${barlow.variable}`}>{children}</div>;
}
