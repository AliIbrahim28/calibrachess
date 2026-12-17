/** About > Credits: who drew the licensed piece sets and under which licence. */
const CREDITS = [
  {
    set: 'Kiwen Suwi',
    author: 'neverRare',
    authorUrl: 'https://github.com/neverRare',
    licence: 'CC BY 4.0',
    licenceUrl: 'https://creativecommons.org/licenses/by/4.0/',
  },
  {
    set: 'Chessnut',
    author: 'Alexis Luengas',
    authorUrl: 'https://github.com/LexLuengas/chessnut-pieces',
    licence: 'Apache License 2.0',
    licenceUrl: 'https://www.apache.org/licenses/LICENSE-2.0',
  },
] as const;

export function PieceCredits() {
  return (
    <div className="piece-credits" aria-labelledby="piece-credits-title">
      <h4 className="piece-credits__title" id="piece-credits-title">
        Credits
      </h4>
      <ul className="piece-credits__list">
        {CREDITS.map((c) => (
          <li key={c.set}>
            {c.set} pieces by{' '}
            <a href={c.authorUrl} target="_blank" rel="noreferrer" className="text-link">
              {c.author}
            </a>
            , used under the{' '}
            <a href={c.licenceUrl} target="_blank" rel="noreferrer" className="text-link">
              {c.licence}
            </a>
            , unchanged.
          </li>
        ))}
        <li>Calibra pieces were drawn for calibrachess. Classic is the set built into react-chessboard.</li>
      </ul>
    </div>
  );
}
