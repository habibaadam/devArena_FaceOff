import type { Metadata, Viewport } from 'next';
import { headers } from 'next/headers';
import { Archivo, Inter, JetBrains_Mono } from 'next/font/google';
import { Providers } from '@/components/providers';
import './globals.css';

// The display face for the whole product: a grotesque with enough width and
// weight to work as a scoreboard. It shared that job with DM Sans until the
// two drifted apart by scope — DM Sans was the root default and Archivo
// overrode it on the landing page and the signed-in app, which left the
// audience display, the most public screen there is, on the face nothing else
// used. Archivo is now the only definition.
//
// No explicit weights: Archivo is variable, so one file carries 100-900 and
// `font-black` still resolves. Naming five static weights made next/font
// download five files at build time instead of one, and a single failed fetch
// among them is what broke the Vercel build — the error surfaces as a null
// regex match on the font URL rather than as a network error, which is why it
// reads as a config fault. The other two faces here are declared the same way
// and have always built.
const archivo = Archivo({
  subsets: ['latin'],
  // The width axis, which the "Now open" scene uses for its wide titles and
  // narrow numerals. Nothing else sets font-stretch, so every other page keeps
  // the default width.
  axes: ['wdth'],
  variable: '--font-archivo',
  display: 'swap',
});

const inter = Inter({
  subsets: ['latin'],
  variable: '--font-inter',
  display: 'swap',
});

const jetbrains = JetBrains_Mono({
  subsets: ['latin'],
  variable: '--font-jetbrains',
  display: 'swap',
});

export const metadata: Metadata = {
  title: {
    // The platform names the tab; a competition names itself through the
    // template when its own page supplies a title.
    default: 'devArena',
    template: '%s · devArena',
  },
  description: 'Learn. Build. Compete. Prove your engineering skills.',
  // Served from apps/web/public/, so the URL is /icon.png — `public` never
  // appears in the path. A path of /public/icon.png 404s.
  icons: '/icon.png',
};

export const viewport: Viewport = {
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#f4f6fb' },
    // Matches --color-surface-0. The phone paints its own chrome with this, so
    // a stale value shows as a navy band above a black page.
    { media: '(prefers-color-scheme: dark)', color: '#000000' },
  ],
  width: 'device-width',
  initialScale: 1,
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  // Set per request by middleware.ts. Reading headers here makes every page
  // dynamic, which costs nothing: each one is an auth-gated client shell.
  const nonce = (await headers()).get('x-nonce') ?? undefined;

  return (
    <html
      lang="en"
      // Light is the default so server-rendered markup has a definite theme;
      // the script below corrects it before paint if the visitor prefers
      // otherwise. It matches the fallback in resolveTheme: anything that
      // cannot state a preference gets light.
      data-theme="light"
      className={`${archivo.variable} ${inter.variable} ${jetbrains.variable}`}
      suppressHydrationWarning
    >
      <head>
        {/*
          Runs before first paint, so a light-mode visitor never sees a dark flash.
          It has to be inline and blocking: any deferred script, including React
          hydration, happens after the browser has already painted.

          Kept deliberately tiny and dependency-free, and mirrors resolve() in
          components/theme-toggle.tsx — if one changes, so must the other.
        */}
        <script
          nonce={nonce}
          // Browsers blank the nonce attribute after parsing so page scripts
          // cannot read it (only the IDL property keeps it). React then sees
          // nonce="" on the client against the server's value and reports a
          // mismatch. The script has already run by that point; the difference
          // is expected and carries no consequence.
          suppressHydrationWarning
          dangerouslySetInnerHTML={{
            __html: `(function(){try{var t=localStorage.getItem('faceoff-theme')||'system';var d=t==='system'?(window.matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light'):t;document.documentElement.dataset.theme=d}catch(e){}})()`,
          }}
        />
      </head>
      <body>
        <a
          href="#main"
          className="sr-only focus:not-sr-only focus:absolute focus:z-50 focus:top-3 focus:left-3 focus:rounded-lg focus:bg-brand focus:px-4 focus:py-2 focus:text-white"
        >
          Skip to content
        </a>
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
