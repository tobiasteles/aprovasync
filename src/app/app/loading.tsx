/** Aparece na hora ao navegar dentro de /app, enquanto a página real é preparada no servidor. */
export default function Loading() {
  return (
    <div
      className="animate-pulse space-y-8"
      aria-busy="true"
      aria-label="Carregando"
    >
      <div className="space-y-3">
        <div className="h-8 w-56 rounded-lg bg-paper-2" />
        <div className="h-4 w-72 rounded-lg bg-paper-2" />
      </div>
      <div className="grid gap-5 sm:grid-cols-2">
        <div className="card h-32" />
        <div className="card h-32" />
      </div>
    </div>
  );
}
