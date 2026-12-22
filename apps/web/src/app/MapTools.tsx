import { t } from '../i18n';
import { FrameIcon, MinusIcon, PlanIcon, PlusIcon, ReliefIcon } from '../shared/icons';
import type { CityMapHandle } from '../features/scene/CityMap';

export function MapTools({
  handle,
  topView,
  onFrame,
}: {
  handle: CityMapHandle;
  topView: boolean;
  onFrame: () => void;
}) {
  const m = t().map;
  return (
    <div className="map-tools" role="group" aria-label={m.controls}>
      <button
        type="button"
        className="icon-button"
        aria-label={m.zoomIn}
        title={m.zoomIn}
        onClick={() => {
          handle.zoomBy(1);
        }}
      >
        <PlusIcon />
      </button>
      <button
        type="button"
        className="icon-button"
        aria-label={m.zoomOut}
        title={m.zoomOut}
        onClick={() => {
          handle.zoomBy(-1);
        }}
      >
        <MinusIcon />
      </button>
      <button
        type="button"
        className="icon-button"
        aria-label={topView ? m.relief : m.topView}
        title={topView ? m.relief : m.topView}
        onClick={() => {
          handle.setTopView(!topView);
        }}
      >
        {topView ? <ReliefIcon /> : <PlanIcon />}
      </button>
      <button
        type="button"
        className="icon-button"
        aria-label={m.wholeCity}
        title={m.wholeCity}
        onClick={onFrame}
      >
        <FrameIcon />
      </button>
    </div>
  );
}
