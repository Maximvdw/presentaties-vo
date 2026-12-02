import { readFileSync } from 'node:fs';

export default function () {
  const { event, quizzes, slidesEmbed } = JSON.parse(readFileSync(new URL('./claper-polls.json', import.meta.url), 'utf8'));
  const modelMatchingQuiz = quizzes.find((quiz) => quiz.title === 'Welk modelbegrip past bij een verkeersmeting?');
  if (!modelMatchingQuiz) throw new Error('De modelbegrippenquiz ontbreekt in claper-polls.json.');

  if (!Number.isInteger(slidesEmbed?.id) || slidesEmbed.id <= 0) throw new Error('De webinhoud met de slides ontbreekt in claper-polls.json.');

  return { modelMatchingEvent: event, modelMatchingQuiz, slidesEmbed };
}
