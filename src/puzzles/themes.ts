export interface PuzzleThemeMeta {
  id: string;
  name: string;
  description: string;
  hintIdea: string;
  nextTimeTip: string;
}

const THEME_TABLE: Record<string, Omit<PuzzleThemeMeta, 'id'>> = {
  mateIn1: {
    name: 'Mate in 1',
    description: 'Deliver checkmate in a single move.',
    hintIdea: 'Look for a check that leaves the enemy king with no escape.',
    nextTimeTip: 'Always scan forcing checks first before considering quiet moves.',
  },
  mateIn2: {
    name: 'Mate in 2',
    description: 'Force checkmate in two moves against any defense.',
    hintIdea: 'Look for a forcing first move that boxes in the enemy king.',
    nextTimeTip: 'Calculate every legal king escape after your first check.',
  },
  mateIn3: {
    name: 'Mate in 3',
    description: 'A three-move forcing sequence that ends in checkmate.',
    hintIdea: 'Look for a series of forcing moves targeting the king.',
    nextTimeTip: 'In mating attacks, keep checking until you confirm the final net.',
  },
  'mateIn4+': {
    name: 'Mate in 4+',
    description: 'A deeper forcing mating attack of four or more moves.',
    hintIdea: 'Look for a forcing attack that keeps the enemy king on the run.',
    nextTimeTip: 'Verify that every check removes another escape square from the king.',
  },
  mateIn4: {
    name: 'Mate in 4',
    description: 'Force checkmate in four moves.',
    hintIdea: 'Look for a forcing sequence that drives the king into a corner.',
    nextTimeTip: 'Keep the initiative with forcing moves when hunting an exposed king.',
  },
  mateIn5: {
    name: 'Mate in 5+',
    description: 'Force checkmate in five or more moves.',
    hintIdea: 'Look for a persistent forcing attack against the king.',
    nextTimeTip: 'Check each defensive resource before committing to a long mating line.',
  },
  mate: {
    name: 'Checkmate',
    description: 'Trap the opponent’s king so it cannot escape capture.',
    hintIdea: 'Look closely at the enemy king’s escape squares.',
    nextTimeTip: 'Whenever pieces point near the enemy king, check for immediate mating nets.',
  },
  fork: {
    name: 'Fork',
    description: 'One piece attacks two or more enemy targets at once.',
    hintIdea: 'Look for a single move that hits two valuable targets at the same time.',
    nextTimeTip: 'Watch for undefended pieces or the king sharing a knight or queen jump.',
  },
  pin: {
    name: 'Pin',
    description: 'Attack a piece that cannot move without exposing a more valuable piece behind it.',
    hintIdea: 'Look for two enemy pieces lined up along the same file, rank, or diagonal.',
    nextTimeTip: 'Spot alignments between enemy pieces and their king or queen.',
  },
  skewer: {
    name: 'Skewer',
    description: 'Attack a valuable piece so that when it moves, a piece behind it falls.',
    hintIdea: 'Look for a high-value piece standing directly in front of another target.',
    nextTimeTip: 'When a king or queen shares a line with another piece, check for line attacks.',
  },
  discoveredAttack: {
    name: 'Discovered attack',
    description: 'Move one piece to uncover an attack from a sliding piece behind it.',
    hintIdea: 'Look for a hidden slider waiting behind one of your own pieces.',
    nextTimeTip: 'Notice whenever your bishop, rook, or queen lines up through another piece.',
  },
  doubleCheck: {
    name: 'Double check',
    description: 'Give check with two pieces at once, forcing the king itself to move.',
    hintIdea: 'Look for a move that gives check while uncovering a second check.',
    nextTimeTip: 'Against a double check, only king moves are legal, so use that forcing power.',
  },
  deflection: {
    name: 'Deflection',
    description: 'Lure a key defending piece away from its important duty.',
    hintIdea: 'Look for an enemy defender that is doing too much at once.',
    nextTimeTip: 'Ask which enemy piece holds the defense together, then try to pull it away.',
  },
  attraction: {
    name: 'Attraction',
    description: 'Draw an enemy piece (often the king) onto a vulnerable square.',
    hintIdea: 'Look for a way to pull an enemy piece onto a dangerous square.',
    nextTimeTip: 'A forcing sacrifice can drag the enemy king into a fork or mating net.',
  },
  decoy: {
    name: 'Decoy',
    description: 'Bait an enemy piece onto a bad square where it gets exploited.',
    hintIdea: 'Look for a forcing bait that pulls an enemy piece into a trap.',
    nextTimeTip: 'Check whether forcing a piece to capture leaves it open to a tactic.',
  },
  interference: {
    name: 'Interference',
    description: 'Place a piece between two enemy pieces to cut their connection.',
    hintIdea: 'Look for a line between two enemy defenders that you can block.',
    nextTimeTip: 'Notice when one enemy piece defends another along a line: blocking that line wins.',
  },
  clearance: {
    name: 'Clearance',
    description: 'Move a piece out of the way to open a square or line for another piece.',
    hintIdea: 'Look for one of your pieces that is blocking a stronger teammate.',
    nextTimeTip: 'If a strong attack is blocked by your own piece, look for a tempo-gaining clearance.',
  },
  sacrifice: {
    name: 'Sacrifice',
    description: 'Give up material now to win checkmate or greater material soon.',
    hintIdea: 'Consider giving up material if the follow-up is completely forcing.',
    nextTimeTip: 'Do not dismiss a capture just because the square looks defended. Calculate one move deeper.',
  },
  hangingPiece: {
    name: 'Hanging piece',
    description: 'Capture an undefended or under-defended enemy piece.',
    hintIdea: 'Scan the board for an enemy piece that has no real defender.',
    nextTimeTip: 'Before every move, scan both sides for any undefended pieces.',
  },
  trappedPiece: {
    name: 'Trapped piece',
    description: 'Cut off all safe escape squares to win an enemy piece.',
    hintIdea: 'Look for an enemy piece with very few safe squares left.',
    nextTimeTip: 'Check whether an overextended enemy bishop, knight, or queen has an escape route.',
  },
  backRankMate: {
    name: 'Back-rank mate',
    description: 'Checkmate a king trapped behind its own pawns on the back rank.',
    hintIdea: 'Look at the enemy king trapped behind its own pawns on the back rank.',
    nextTimeTip: 'Always watch for weak back ranks, both to attack and to create luft for your own king.',
  },
  smotheredMate: {
    name: 'Smothered mate',
    description: 'Deliver knight checkmate against a king boxed in by its own pieces.',
    hintIdea: 'Look at how tightly the enemy king is hemmed in by its own pieces.',
    nextTimeTip: 'A knight plus a boxed-in corner king often hides a queen sacrifice and smothered mate.',
  },
  arabianMate: {
    name: 'Arabian mate',
    description: 'A rook and knight team up to mate a king in the corner.',
    hintIdea: 'Look for a rook and knight working together near the corner.',
    nextTimeTip: 'A knight two squares diagonally from a cornered king supports a rook mate right beside it.',
  },
  anastasiaMate: {
    name: "Anastasia's mate",
    description: 'A knight cuts off escape squares while a rook or queen mates along the edge file.',
    hintIdea: 'Look for a knight controlling the escape squares along the edge of the board.',
    nextTimeTip: 'Notice when a knight guards both king escape squares near the h- or a-file.',
  },
  promotion: {
    name: 'Promotion',
    description: 'Push a pawn to the last rank to gain a decisive new piece.',
    hintIdea: 'Look closely at your advanced pawn close to the promotion rank.',
    nextTimeTip: 'In tactics and endgames, count how fast a passed pawn can reach the last rank.',
  },
  underPromotion: {
    name: 'Underpromotion',
    description: 'Promote a pawn to a knight, rook, or bishop instead of a queen.',
    hintIdea: 'A queen promotion may not be best. Check what another promoted piece achieves.',
    nextTimeTip: 'Check knight promotions for instant checks/forks and rook promotions to avoid stalemate.',
  },
  zugzwang: {
    name: 'Zugzwang',
    description: 'Put the opponent in a position where every legal move worsens their game.',
    hintIdea: 'Look for a waiting move that leaves the opponent with only bad replies.',
    nextTimeTip: 'In quiet endgames, passing the move to the opponent can be stronger than rushing.',
  },
  quietMove: {
    name: 'Quiet move',
    description: 'A non-checking, non-capturing move that sets up an unstoppable threat.',
    hintIdea: 'The strongest move here is not a capture or check. Look for a calm threat.',
    nextTimeTip: 'When checks do not work, look for a quiet move that threatens mate or traps a piece.',
  },
  capturingDefender: {
    name: 'Remove the defender',
    description: 'Eliminate the enemy piece guarding a key square or target.',
    hintIdea: 'Look at which enemy piece is holding the defense together.',
    nextTimeTip: 'Count attackers and defenders: removing the sole defender often wins material cleanly.',
  },
  exposedKing: {
    name: 'Exposed king',
    description: 'Exploit an uncastled or stripped king with forcing moves.',
    hintIdea: 'Look for forcing moves against the open enemy king.',
    nextTimeTip: 'When the opponent’s king lacks pawn shelter, look for open lines and checks right away.',
  },
  kingsideAttack: {
    name: 'Kingside attack',
    description: 'Concentrate pieces to break through on the kingside.',
    hintIdea: 'Look for a breakthrough toward the enemy kingside.',
    nextTimeTip: 'Bring rooks, bishops, and queen together before launching a kingside strike.',
  },
  queensideAttack: {
    name: 'Queenside attack',
    description: 'Strike at targets or a castled king on the queenside.',
    hintIdea: 'Look for pressure along the queenside files and diagonals.',
    nextTimeTip: 'Open lines on the queenside can rapidly overwhelm a slow defense.',
  },
  advancedPawn: {
    name: 'Advanced pawn',
    description: 'Use a pawn far up the board to create threats or force promotion.',
    hintIdea: 'Look at how your far-advanced pawn can decide the tactic.',
    nextTimeTip: 'A pawn on the 6th or 7th rank is a tactical weapon. Calculate pushes and sacrifices around it.',
  },
  attackingF2F7: {
    name: 'Attacking f2 / f7',
    description: 'Target the weak f2 or f7 square guarded only by the king early on.',
    hintIdea: 'Look at the vulnerable f2 or f7 square next to the king.',
    nextTimeTip: 'In the opening, always watch the f2/f7 square, since it starts defended only by the king.',
  },
  endgame: {
    name: 'Endgame',
    description: 'Precise technique with few pieces left on the board.',
    hintIdea: 'Calculate carefully: king activity and pawn races matter most now.',
    nextTimeTip: 'In endgames, activate your king and calculate pawn promotion races step by step.',
  },
  rookEndgame: {
    name: 'Rook endgame',
    description: 'Tactics and active rook technique in rook endgames.',
    hintIdea: 'Keep your rook active, behind passed pawns or cutting off the enemy king.',
    nextTimeTip: 'In rook endgames, active rooks and passed pawns outweigh passive defense.',
  },
  pawnEndgame: {
    name: 'Pawn endgame',
    description: 'Pure king-and-pawn calculation, opposition, and breakthroughs.',
    hintIdea: 'Count the pawn race and check key king squares carefully.',
    nextTimeTip: 'In king-and-pawn endings, calculate every tempo before pushing a pawn.',
  },
  bishopEndgame: {
    name: 'Bishop endgame',
    description: 'Diagonal control, passed pawns, and color-complex tactics.',
    hintIdea: 'Use your bishop’s long diagonal to stop enemy pawns or support yours.',
    nextTimeTip: 'In bishop endgames, place pawns carefully so your bishop stays active.',
  },
  knightEndgame: {
    name: 'Knight endgame',
    description: 'Calculation of knight forks, outposts, and pawn races.',
    hintIdea: 'Look for a key knight jump that controls the board or forks targets.',
    nextTimeTip: 'Knights struggle against distant passed pawns. Watch for tempo-gaining forks.',
  },
  queenEndgame: {
    name: 'Queen endgame',
    description: 'Forcing checks, pawn pushes, and queen trades in the endgame.',
    hintIdea: 'Look for a forcing check or queen trade that decides the pawn race.',
    nextTimeTip: 'In queen endgames, centralize your queen and check for perpetual checks before trading.',
  },
  opening: {
    name: 'Opening',
    description: 'An early tactical opportunity during opening development.',
    hintIdea: 'Look for a sharp early tactic against an uncoordinated setup.',
    nextTimeTip: 'Develop quickly and watch for tactical punishment when the opponent neglects development.',
  },
  middlegame: {
    name: 'Middlegame',
    description: 'Tactical play with most pieces still active on the board.',
    hintIdea: 'Look at how your active pieces coordinate against weak points.',
    nextTimeTip: 'In rich middlegames, check captures, checks, and threats on every turn.',
  },
  short: {
    name: 'Short puzzle',
    description: 'A quick two-move tactical sequence.',
    hintIdea: 'Look for a crisp two-move tactic.',
    nextTimeTip: 'Always verify the opponent’s single strongest reply one move ahead.',
  },
  long: {
    name: 'Long puzzle',
    description: 'A three-move tactical combination.',
    hintIdea: 'Calculate the full forcing sequence through the third move.',
    nextTimeTip: 'Visualize the board two and three moves ahead before playing the first move.',
  },
  veryLong: {
    name: 'Very long puzzle',
    description: 'A deep combination of four or more moves.',
    hintIdea: 'Follow the forcing moves all the way to the finish.',
    nextTimeTip: 'Break deep lines into clear milestones: first force a concession, then finish cleanly.',
  },
  oneMove: {
    name: 'One-move tactic',
    description: 'A single decisive tactical move.',
    hintIdea: 'One strong move settles the position immediately.',
    nextTimeTip: 'Never rush past a one-move tactical strike. Scan checks and captures first.',
  },
  crushing: {
    name: 'Crushing',
    description: 'Win a decisive advantage in material or position.',
    hintIdea: 'Look for a forcing move that wins clear material or breaks the defense.',
    nextTimeTip: 'When you have a decisive edge, look for the cleanest forcing win.',
  },
  advantage: {
    name: 'Advantage',
    description: 'Build a clear, lasting edge through precise play.',
    hintIdea: 'Look for the move that secures a clear positional or material edge.',
    nextTimeTip: 'Small tactical edges compound quickly when you keep the initiative.',
  },
  equality: {
    name: 'Equality',
    description: 'Find the only resource that saves the game and equalizes.',
    hintIdea: 'Look for a saving resource or counterattack to hold the balance.',
    nextTimeTip: 'Even in tough spots, look for active counterplay or stalemate resources.',
  },
  defensiveMove: {
    name: 'Defensive move',
    description: 'Find the precise move that neutralizes the opponent’s threat.',
    hintIdea: 'Identify the opponent’s sharpest threat and stop it cleanly.',
    nextTimeTip: 'Before attacking, check what your opponent is threatening on the very next turn.',
  },
  intermezzo: {
    name: 'Intermezzo',
    description: 'Insert an unexpected forcing in-between move before recapturing.',
    hintIdea: 'Do not recapture automatically. Check if a stronger forcing move comes first.',
    nextTimeTip: 'Before making an automatic recapture, pause and look for an in-between check or threat.',
  },
  xRayAttack: {
    name: 'X-ray attack',
    description: 'Attack or defend a square right through another piece on the same line.',
    hintIdea: 'Look through the pieces on a shared rank, file, or diagonal.',
    nextTimeTip: 'Sliding pieces still exert indirect power through intervening pieces on open lines.',
  },
  castling: {
    name: 'Castling',
    description: 'Use castling tactically to bring the rook into play or shield the king.',
    hintIdea: 'Remember that castling can defend and attack with the rook at once.',
    nextTimeTip: 'Check whether castling solves king safety and activates a rook simultaneously.',
  },
  enPassant: {
    name: 'En passant',
    description: 'Use the special en passant pawn capture tactically.',
    hintIdea: 'Check if a recent two-square pawn push allows an en passant capture.',
    nextTimeTip: 'Remember en passant is only legal on the very next turn after a two-square pawn advance.',
  },
  others: {
    name: 'General tactics',
    description: 'A practical tactical idea combining calculation and piece coordination.',
    hintIdea: 'Look for the most forcing move that improves your position or wins material.',
    nextTimeTip: 'Check all checks, captures, and direct attacks before settling on a quiet move.',
  },
};

/**
 * Meta tags that describe length/phase/outcome rather than the primary tactical motif.
 * Used when prioritizing which theme to highlight first in explanations and suggestions.
 */
export const SECONDARY_META_THEMES = new Set<string>([
  'short',
  'long',
  'veryLong',
  'oneMove',
  'opening',
  'middlegame',
  'endgame',
  'crushing',
  'advantage',
  'equality',
  'master',
  'masterVsMaster',
  'superGM',
]);

/**
 * Formats any unknown camelCase or snake_case theme tag into a readable title
 * without ever throwing.
 */
export function humanizeThemeTag(rawTag: string): string {
  const cleaned = String(rawTag ?? '').trim();
  if (!cleaned) return 'Tactics';
  const spaced = cleaned
    .replace(/[_-]+/g, ' ')
    .replace(/([a-z])([A-Z0-9])/g, '$1 $2')
    .replace(/([0-9])([A-Za-z])/g, '$1 $2')
    .replace(/\s+/g, ' ')
    .trim();
  return spaced.charAt(0).toUpperCase() + spaced.slice(1).toLowerCase();
}

export function getThemeInfo(rawTag: string): PuzzleThemeMeta {
  const key = String(rawTag ?? '').trim();
  const entry = THEME_TABLE[key];
  if (entry) {
    return { id: key, ...entry };
  }
  const readable = humanizeThemeTag(key);
  return {
    id: key || 'others',
    name: readable,
    description: `Spot the ${readable.toLowerCase()} motif in this position.`,
    hintIdea: 'Look closely at forcing checks, captures, and undefended pieces.',
    nextTimeTip: 'Check forcing moves first and verify your opponent’s sharpest reply.',
  };
}

/**
 * Picks the most instructive primary tactical theme from a puzzle's theme list.
 */
export function getPrimaryTacticalTheme(themes: string[]): PuzzleThemeMeta {
  if (!themes || themes.length === 0) {
    return getThemeInfo('others');
  }
  const tactical = themes.find((t) => !SECONDARY_META_THEMES.has(t));
  return getThemeInfo(tactical ?? themes[0]);
}

/**
 * Maps a Game Stats mistake-type key (from src/stats/computeStats.ts)
 * to the matching Lichess puzzle theme ID for the "Practice this theme" button.
 */
export function mapWeaknessKeyToPuzzleTheme(
  weaknessKey: string,
): { themeId: string; label: string } | null {
  switch (weaknessKey) {
    case 'fork':
      return { themeId: 'fork', label: 'Fork' };
    case 'pin':
      return { themeId: 'pin', label: 'Pin' };
    case 'backRank':
    case 'back-rank':
      return { themeId: 'backRankMate', label: 'Back-rank mate' };
    case 'hungPiece':
    case 'hung-piece':
    case 'loosePiece':
    case 'loose-piece':
      return { themeId: 'hangingPiece', label: 'Hanging piece' };
    case 'missedMate':
    case 'missed-mate':
    case 'allowedMate':
    case 'allowed-mate':
    case 'mate':
      return { themeId: 'mate', label: 'Checkmate' };
    case 'missed-tactic':
      return { themeId: 'short', label: 'Tactics' };
    case 'endgameMistake':
    case 'endgame-mistake':
      return { themeId: 'endgame', label: 'Endgame' };
    case 'openingMistake':
    case 'opening-mistake':
      return { themeId: 'opening', label: 'Opening' };
    default:
      return null;
  }
}

export function getAllKnownThemes(): PuzzleThemeMeta[] {
  return Object.keys(THEME_TABLE).map((id) => getThemeInfo(id));
}
