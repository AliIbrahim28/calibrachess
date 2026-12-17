import { DESIGNS, designInfo } from '../../design/designs';
import { useDesign } from '../../design/designStore';

/**
 * Settings > Appearance > Design. Each choice swaps the whole look; picking
 * one also switches to the mode, board and pieces it was drawn with.
 */
export function DesignPicker() {
  const { design, chooseDesign } = useDesign();
  const current = designInfo(design);

  return (
    <div className="setting-row design-picker">
      <span className="setting-row__label" id="design-picker-label">
        Design
      </span>
      <div className="design-picker__body">
        <div className="design-picker__list" role="radiogroup" aria-labelledby="design-picker-label">
          {DESIGNS.map((d) => (
            <button
              key={d.id}
              type="button"
              role="radio"
              aria-checked={design === d.id}
              className={`design-choice ${design === d.id ? 'design-choice--active' : ''}`}
              onClick={() => chooseDesign(d.id)}
            >
              <span className="design-choice__swatch" aria-hidden="true">
                {d.swatch.map((colour, i) => (
                  <span key={i} style={{ background: colour }} />
                ))}
              </span>
              <span className="design-choice__label">{d.label}</span>
            </button>
          ))}
        </div>
        <p className="design-picker__concept">{current.concept}</p>
      </div>
    </div>
  );
}
