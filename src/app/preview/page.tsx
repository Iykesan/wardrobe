import PreviewStudio from "@/features/preview/components/PreviewStudio";

export default function PreviewPage() {
  return (
    <main className="flex flex-col gap-8">
      <header className="flex flex-col gap-3">
        <span className="text-xs font-semibold uppercase tracking-[0.22em] text-accent">
          Phase 3 feasibility prototype
        </span>
        <h1 className="text-4xl font-semibold tracking-tight text-ink">
          Preview a simple outfit silhouette
        </h1>
        <p className="max-w-2xl text-base leading-7 text-muted">
          This desktop-first prototype shows a T-shirt and trousers shaped to one
          mannequin, so you can compare colors and viewing angles. It does not
          predict sizing, construction, or real-world fit.
        </p>
      </header>
      <PreviewStudio />
    </main>
  );
}
