/// The stage, behind the sign-in and create-account forms.
///
/// These pages are still a brand moment rather than a work surface — the last
/// thing someone sees before they are inside, and the first if they are
/// deciding whether to bother. The app's own pages deliberately do not get
/// this: a dashboard or a code editor needs a quiet ground.
///
/// The landing page's two territories, with the form standing on the seam
/// between them rather than to one side. A face-off is a division and this is
/// the moment before someone picks a side, so the dividing line running behind
/// the panel is the right place for them to be.
///
/// Fixed rather than absolute, so a tall form (create-account, with Google and
/// a password field) scrolls over a stage that stays put instead of dragging a
/// diagonal down the page with it.
export function AuthBackdrop() {
  return (
    <div aria-hidden className="split-stage pointer-events-none fixed inset-0 z-0">
      <div className="split-ground-a" />
      <div className="split-ground-b" />
      <div className="split-seam-a" />
      <div className="split-seam-b" />
    </div>
  );
}
