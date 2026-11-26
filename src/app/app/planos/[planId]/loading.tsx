/** Esqueleto da tela do plano: aparece na hora ao abrir um plano. */
export default function Loading() {
  return (
    <div
      className="animate-pulse space-y-6"
      aria-busy="true"
      aria-label="Carregando plano"
    >
      <div className="h-8 w-64 rounded-lg bg-paper-2" />
      <div className="card h-28" />
      <div className="space-y-3">
        <div className="h-14 rounded-2xl bg-paper-2" />
        <div className="h-14 rounded-2xl bg-paper-2" />
        <div className="h-14 rounded-2xl bg-paper-2" />
      </div>
    </div>
  );
}
