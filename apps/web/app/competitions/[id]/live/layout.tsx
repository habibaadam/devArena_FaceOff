import { Barlow, Big_Shoulders } from 'next/font/google';

// Loaded here, not in the root layout, so only the live stage downloads them.
// Big Shoulders (formerly Big Shoulders Display) is variable: one file, every weight.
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
