/**
 * Autor y artista de las series de TCB Scans. La web no los muestra, así que se
 * mantiene esta tabla a mano; las series que no estén aquí salen sin autor.
 */
export interface Credits {
  readonly author: string
  readonly artist: string
}

const same = (name: string): Credits => ({ author: name, artist: name })

const CREDITS: Record<string, Credits> = {
  'one piece': same('Eiichiro Oda'),
  'jujutsu kaisen': same('Gege Akutami'),
  'jujutsu kaisen modulo': { author: 'Gege Akutami', artist: 'Yuji Iwasaki' },
  'my hero academia': same('Kohei Horikoshi'),
  'my hero academia vigilantes': { author: 'Hideyuki Furuhashi', artist: 'Betten Court' },
  'chainsaw man': same('Tatsuki Fujimoto'),
  'black clover': same('Yuki Tabata'),
  kagurabachi: same('Takeru Hokazono'),
  'undead unluck': same('Yoshifumi Tozuka'),
  'sakamoto days': same('Yuto Suzuki'),
  'hunter x hunter': same('Yoshihiro Togashi'),
  'witch watch': same('Kenta Shinohara'),
  'boruto two blue vortex': { author: 'Masashi Kishimoto', artist: 'Mikio Ikemoto' },
  dandadan: same('Yukinobu Tatsu'),
  mashle: same('Hajime Komoto'),
  haikyuu: same('Haruichi Furudate'),
  'attack on titan': same('Hajime Isayama'),
  'demon slayer': same('Koyoharu Gotouge'),
  'dr stone': { author: 'Riichiro Inagaki', artist: 'Boichi' },
  gachiakuta: same('Kei Urana'),
  'blue lock': { author: 'Muneyuki Kaneshiro', artist: 'Yusuke Nomura' },
  'one punch man': { author: 'ONE', artist: 'Yusuke Murata' },
  'spy x family': same('Tatsuya Endo'),
  'kaiju no 8': same('Naoya Matsumoto'),
  'akane banashi': { author: 'Yuki Suenaga', artist: 'Takamasa Moue' },
  'ichi the witch': { author: 'Osamu Nishi', artist: 'Shiro Usazaki' },
  'nues exorcist': same('Kota Kawae'),
  'dragon ball super': { author: 'Akira Toriyama', artist: 'Toyotarou' },
  'choujin x': same('Sui Ishida'),
  'the elusive samurai': same('Yusei Matsui'),
}

const ALIASES: Record<string, string> = {
  haikyu: 'haikyuu',
  'shingeki no kyojin': 'attack on titan',
  'kimetsu no yaiba': 'demon slayer',
  'boku no hero academia': 'my hero academia',
  'vigilantes': 'my hero academia vigilantes',
  'dan da dan': 'dandadan',
  'mashle magic and muscles': 'mashle',
  'kaiju no8': 'kaiju no 8',
}

export function normalizeTitle(title: string): string {
  return title
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[’'.:!]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
}

export function knownCredits(title: string): Credits | undefined {
  const key = normalizeTitle(title)
  return CREDITS[ALIASES[key] ?? key]
}
