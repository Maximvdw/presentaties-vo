import { readFileSync } from 'node:fs';

export default function () {
  const { event, quizzes, slidesEmbed } = JSON.parse(readFileSync(new URL('./claper-polls.json', import.meta.url), 'utf8'));
  const modelMatchingQuiz = quizzes.find((quiz) => quiz.title === 'Welk modelbegrip past bij een verkeersmeting?');
  if (!modelMatchingQuiz) throw new Error('De modelbegrippenquiz ontbreekt in claper-polls.json.');

  if (!Number.isInteger(slidesEmbed?.id) || slidesEmbed.id <= 0) throw new Error('De webinhoud met de slides ontbreekt in claper-polls.json.');

  const modelMatchingImages = {
    4: { src: './images/model-sosa.png', alt: 'SOSA-diagram met de richting tussen Observation en Sensor' },
    5: { src: './images/model-sosa.png', alt: 'SOSA-diagram met de relaties naar ObservableProperty' },
    6: { src: './images/documentatie-prov-used.png', alt: 'PROV-O-documentatie van used: Activity gebruikt Entity' },
    7: { src: './images/documentatie-prov-used.png', alt: 'PROV-O-documentatie van used: Activity gebruikt Entity' },
  };

  return { modelMatchingEvent: event, modelMatchingQuiz, modelMatchingImages, slidesEmbed };
}
