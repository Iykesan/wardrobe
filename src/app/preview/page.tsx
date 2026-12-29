import PreviewStudio from "@/features/preview/components/PreviewStudio";

export default function PreviewPage() {
  return (
    <main className="flex flex-col gap-6">
      <header className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold text-ink">Try on clothes</h1>
        <p className="text-sm text-muted">
          Choose pieces from your wardrobe and see them on the mannequin.
        </p>
      </header>
      <PreviewStudio />
    </main>
  );
}
