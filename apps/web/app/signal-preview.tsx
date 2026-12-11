import { Activity, ArrowUpRight, Check } from "lucide-react";

const contours = Array.from({ length: 13 }, (_, index) => (
  `M-16 ${233 + index * 7} C124 ${147 + index * 7} 215 ${345 + index * 7} 384 ${229 + index * 7} S563 ${168 + index * 7} 703 ${217 + index * 7}`
));

export function SignalPreview() {
  return (
    <div className="signal-preview" aria-hidden="true">
      <svg className="signal-contours" viewBox="0 0 640 375" preserveAspectRatio="none">
        {contours.map((path) => <path key={path} d={path} />)}
        <path className="signal-arc" d="M410 136a106 106 0 0 1 198 11" />
      </svg>
      <span className="sample-flag">SAMPLE DATA</span>
      <span className="signal-index">SIGNAL STUDY / 01</span>
      <div className="preview-card preview-rule"><small>01 / SAVED RULE</small><strong>$350k floor</strong><span>Set by the holder</span></div>
      <div className="preview-device">
        <div className="preview-screen">
          <div className="preview-notch" />
          <div className="preview-brand"><b>anchor</b><span>REPLAY</span></div>
          <small>02 / COINGECKO CHECK</small>
          <span className="preview-metric">Observed liquidity</span>
          <strong className="preview-value">$286k</strong>
          <div className="preview-chart">
            <svg viewBox="0 0 160 42" preserveAspectRatio="none">
              <path className="preview-floor" d="M0 23H160" />
              <path className="preview-trend" pathLength="1" d="M1 9L15 11 29 8 43 14 57 12 71 17 85 16 99 23 113 25 127 30 141 32 158 38" />
            </svg>
            <span>Approved floor: $350k</span>
          </div>
          <div className="preview-result"><Activity size={13} /> Rule breached</div>
        </div>
      </div>
      <div className="preview-card preview-breach"><small>03 / INVESTIGATION</small><strong>Rule breached</strong><span>Below approved floor</span></div>
      <span className="preview-caption"><Check size={13} /> Evidence, not a trade <ArrowUpRight size={12} /></span>
    </div>
  );
}
