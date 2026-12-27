import { clamp } from './squad.js';

// Súmula v1: conversão do mérito individual já calculado pelo motor no apito final.
// A nota não realimenta o MVP, evolução, força, sorteio de lances ou desempate.
export const ratingExplanation = 'A nota vai de 0 a 10: parte de 6 e soma 0,6 × mérito, com uma casa decimal. A nota vale pela vaga em que o jogador atuou, não pela posição de origem. No mérito, cada gol vale 4; assistência, 1,5; defesa, 0,35; chute, 0,20; amarelo, −0,45; vermelho, −3; gol contra, −1,5; pênalti não convertido (para fora, na trave ou defendido), −1; pênalti defendido, mais 1 para o goleiro, além da defesa. Cada gol sofrido com ele em campo tira 0,9 do goleiro, 0,45 do defensor e 0,12 do meio-campista (atacante não perde). Somam-se minutos/150, até 1,2 para goleiro ou defensor da vaga sem sofrer gol (proporcional aos minutos) e +0,40 por vitória ou −0,40 por derrota. Jogar fora da posição de origem desconta até 2,2 pontos de mérito, conforme o encaixe na vaga. Só conta quem jogou.';
export function averageRating(sumTenths, games) {
  return games ? Math.round(sumTenths / games) / 10 : null;
}
export function formatRating(value) {
  return Number.isFinite(value) ? value.toFixed(1).replace('.', ',') : '—';
}
export function ratingTenths(merit) {
  return Math.round(clamp(6 + .6 * merit, 0, 10) * 10);
}
export function rateAppearance(s, p, merit) {
  const tenths = ratingTenths(merit);
  s.matchRating = p.matchRating = tenths / 10;
  p.ratingSumTenths = (p.ratingSumTenths ?? 0) + tenths;
  p.ratedGames = (p.ratedGames ?? 0) + 1;
  p.averageMatchRating = averageRating(p.ratingSumTenths, p.ratedGames);
  p.recentRatings = [...(p.recentRatings ?? []), tenths].slice(-5); // o momento pesa no valor de mercado
}
