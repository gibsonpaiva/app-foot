import { normalizeName } from './model.mjs';

export const season = 2025;
export const patch = '0e8cd437110adfa79252732a0e6f2f300dab6ac0'; // manifest 2027.15
export const resultsRev = '87c56de7a684f1de9e907e22ea09e990284a3e93';
export const patchBase = `https://raw.githubusercontent.com/Brasfoot-Next/database/${patch}`;
export const resultsBase = `https://raw.githubusercontent.com/openfootball/south-america/${resultsRev}/brazil`;
// Divisões de 2025, não as divisões atuais do patch. Siglas e cores de interface editoriais.
const rows = `A|flamengo|Flamengo|FLA|b31d32|CR Flamengo|Flamengo RJ
A|palmeiras|Palmeiras|PAL|17633a|SE Palmeiras
A|cruzeiro|Cruzeiro|CRU|234eac|Cruzeiro EC
A|mirassol|Mirassol|MIR|efd046|Mirassol FC
A|fluminense|Fluminense|FLU|7f233d|Fluminense FC
A|botafogo|Botafogo-RJ|BOT|292a30|Botafogo FR|Botafogo|Botafogo RJ
A|bahia|Bahia|BAH|2058a2|EC Bahia
A|sao-paulo|São Paulo|SAO|bc2635|São Paulo FC
A|gremio|Grêmio|GRE|2687bb|Grêmio FBPA
A|bragantino|Red Bull Bragantino|RBB|ad2436|RB Bragantino|Bragantino
A|atletico-mineiro|Atlético-MG|CAM|303038|CA Mineiro|Atletico Mineiro|Atlético MG
A|santos|Santos|SAN|eae9e6|Santos FC
A|corinthians|Corinthians|COR|262626|SC Corinthians Paulista
A|vasco|Vasco da Gama|VAS|292b31|CR Vasco da Gama|Vasco DA Gama RJ|Vasco
A|vitoria|Vitória|VIT|ad2534|EC Vitória
A|internacional|Internacional|INT|b92132|SC Internacional
A|ceara|Ceará|CEA|353535|Ceará SC
A|fortaleza|Fortaleza|FOR|22489c|Fortaleza EC|Fortaleza EC CE
A|juventude|Juventude|JUV|267647|EC Juventude
A|sport|Sport Recife|SPT|a42131|SC Recife|Sport Club do Recife|Sport
B|coritiba|Coritiba|CFC|1b6646|Coritiba PR|Coritiba FC
B|athletico-paranaense|Athletico-PR|CAP|b22436|Athletico Paranaense|Atletico Paranaense|Atletico-PR
B|chapecoense|Chapecoense|CHA|258453|Chapecoense-sc|Chapecoense AF
B|remo|Remo|REM|222f57|Remo PA|Clube do Remo
B|criciuma|Criciúma|CRI|e7bd38|Criciúma SC
B|goias|Goiás|GOI|197548|Goiás GO|Goias EC
B|novorizontino|Novorizontino|NOV|ddb73a|Grêmio Novorizontino SP|Grêmio Novorizontino
B|crb|CRB|CRB|c43043|CR Brasil AL|CR Brasil|CRB AL
B|avai|Avaí|AVA|346ab5|Avaí SC|Avai FC
B|cuiaba|Cuiabá|CUI|35754a|Cuiabá MT|Cuiaba EC
B|atletico-goianiense|Atlético-GO|ACG|ad2434|Atlético Goianiense|Atletico GO
B|operario-pr|Operário-PR|OPE|37383b|Operário Ferroviário PR|Operario-PR|Operario Ferroviario
B|vila-nova|Vila Nova|VNO|b62839|Vila Nova GO|Vila Nova FC
B|america-mineiro|América-MG|AME|206441|América MG|America Mineiro
B|athletic|Athletic Club|ATH|353537|Athletic MG|Athletic Club MG|Athletic Club SJDR|Athletic
B|botafogo-sp|Botafogo-SP|BSP|ae2536|Botafogo SP|Botafogo Ribeirao Preto
B|ferroviaria|Ferroviária|AFE|822e43|Ferroviária SP|Associação Ferroviária de Esportes
B|amazonas|Amazonas|AMZ|e3b62b|Amazonas FC AM|Amazonas FC
B|volta-redonda|Volta Redonda|VRE|e4bd39|Volta Redonda RJ|Volta Redonda FC
B|paysandu|Paysandu|PAY|629dc9|Paysandu PA|Paysandu SC`;

export const clubs = rows.split('\n').map(line => {
  const [division, id, name, short, hex, ...aliases] = line.split('|');
  return { id, division, name, short, color: `#${hex}`, aliases };
});
const byName = new Map();
for (const c of clubs) for (const alias of [c.id, c.name, ...c.aliases]) {
  const key = normalizeName(alias);
  if (byName.has(key) && byName.get(key) !== c) throw new Error(`Alias de clube ambíguo: ${alias}`);
  byName.set(key, c);
}
export const findClub = name => byName.get(normalizeName(name));
// Só equivalências explícitas, restritas a clube e setor. Não casar por sobrenome isolado.
const playerAliases = {
  'flamengo:MF': { 'g de arrascaeta': 'giorgian de arrascaeta', 'arrascaeta': 'giorgian de arrascaeta', 'n de la cruz': 'nicolas de la cruz', 'de la cruz': 'nicolas de la cruz' },
  'flamengo:GK': { 'a rossi': 'agustin rossi' },
  'flamengo:FW': { 'g plata': 'gonzalo plata' },
  'flamengo:DF': { 'g varela': 'guillermo varela' },
};
export function playerKey(club, role, name) {
  const n = normalizeName(name);
  const aliases = playerAliases[`${club}:${role}`];
  return aliases && Object.hasOwn(aliases, n) ? aliases[n] : n;
}
