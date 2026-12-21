/** About > Credits: who drew the pieces. */
export function PieceCredits() {
  return (
    <div className="piece-credits" aria-labelledby="piece-credits-title">
      <h4 className="piece-credits__title" id="piece-credits-title">
        Credits
      </h4>
      <ul className="piece-credits__list">
        <li>Calibra pieces were drawn for calibrachess.</li>
        <li>Classic pieces come with react-chessboard.</li>
      </ul>
    </div>
  );
}
