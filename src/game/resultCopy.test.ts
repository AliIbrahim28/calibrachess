import { describe, expect, it } from 'vitest';
import { displayResultMessage } from './resultCopy';

describe('displayResultMessage', () => {
  it('turns old em-dash result lines into plain copy', () => {
    expect(displayResultMessage('Checkmate \u2014 White wins!')).toBe('Checkmate, White wins!');
    expect(displayResultMessage('Draw \u2014 Stalemate')).toBe('Draw, Stalemate');
  });
  it('leaves new messages alone', () => {
    expect(displayResultMessage('Draw by stalemate')).toBe('Draw by stalemate');
  });
});
