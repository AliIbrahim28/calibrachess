import { EMPTY_BOARD_FEN, START_POSITION_FEN } from './fen';

export interface EditorTemplate {
  id: string;
  label: string;
  description: string;
  fen: string;
  /** Empty board is an editor clear preset (0 kings); all playable templates pass legality validation. */
  isPlayableTemplate: boolean;
}

export const EDITOR_TEMPLATES: readonly EditorTemplate[] = [
  {
    id: 'start',
    label: 'Starting position',
    description: 'Standard chess starting setup.',
    fen: START_POSITION_FEN,
    isPlayableTemplate: true,
  },
  {
    id: 'empty',
    label: 'Empty board',
    description: 'Clear all squares and place pieces from scratch.',
    fen: EMPTY_BOARD_FEN,
    isPlayableTemplate: false,
  },
  {
    id: 'kqk',
    label: 'King and Queen vs King',
    description: 'Practice the basic Queen checkmate.',
    fen: '8/8/8/4k3/8/8/8/3QK3 w - - 0 1',
    isPlayableTemplate: true,
  },
  {
    id: 'krk',
    label: 'King and Rook vs King',
    description: 'Practice driving the lone king to the edge with a Rook.',
    fen: '8/8/8/4k3/8/8/8/3RK3 w - - 0 1',
    isPlayableTemplate: true,
  },
  {
    id: 'kpk',
    label: 'King and Pawn vs King',
    description: 'Practice opposition and pawn promotion.',
    fen: '8/8/8/4k3/8/4P3/4K3/8 w - - 0 1',
    isPlayableTemplate: true,
  },
  {
    id: 'back-rank-mate',
    label: 'Back-rank mate in one',
    description: 'Classic back-rank checkmate pattern (Ra8#).',
    fen: '6k1/5ppp/8/8/8/8/5PPP/R5K1 w - - 0 1',
    isPlayableTemplate: true,
  },
] as const;
