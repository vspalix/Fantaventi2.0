/** Il gioco in tre passi: pagina iniziale e primo ingresso. */
export function HowToPlay() {
  const steps = [
    { title: "Crea la rosa", detail: "20 calciatori, uno per ogni club di Serie A. Nessun credito e nessuna asta." },
    { title: "Schiera la formazione", detail: "Prima di ogni giornata: 11 titolari, la panchina, capitano e vice." },
    { title: "Sfida la tua lega", detail: "I voti delle partite diventano punti e muovono la classifica tra amici." },
  ];
  return (
    <ol className="how-steps">
      {steps.map((step) => (
        <li key={step.title}>
          <div>
            <strong>{step.title}</strong>
            <span>{step.detail}</span>
          </div>
        </li>
      ))}
    </ol>
  );
}
