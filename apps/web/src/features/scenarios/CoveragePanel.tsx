import type { StationItem, StudyAreaItem } from '../../api/client';
import { t } from '../../i18n';
import { formatDateTime } from '../../shared/format';
import { ScopeNotes } from '../limits/Notes';
import { figuresOf } from './figures';
import { hasChanges } from './scenario';
import {
  AreaField,
  Assumptions,
  ChangesList,
  CoverageLegend,
  Delta,
  HypotheticalBadge,
  NoEffectNote,
  RadiusField,
  ToolButtons,
  ToolHint,
} from './ScenarioParts';
import { PendingNote, ScenarioStatus } from './ScenarioStatus';
import { changeItems, type Tool } from './scenarioView';
import type { ScenarioState } from './useScenario';

/** La cifra de la lente, sobre el mapa: qué parte del área queda cerca de una estación. */
export function CoverageHeadline({ state }: { state: ScenarioState }) {
  const m = t().scenario;
  if (state.shown === undefined) return <ScenarioStatus state={state} />;
  const f = figuresOf(state.shown);
  const changed = hasChanges(state.scenario);
  return (
    <>
      <p className="headline__text">{m.headline(f.areaName, f.radius)}</p>
      {changed && (
        <p className="headline__sub coverage-compare">
          <HypotheticalBadge />
          <span>{m.compare(f.baseShare)}</span>
          <Delta figures={f} />
        </p>
      )}
      <PendingNote pending={state.pending} />
    </>
  );
}

/** El panel de «Cobertura»: herramientas, medida, cambios hechos y qué se da por supuesto. */
export function CoveragePanel({
  state,
  areas,
  stations,
  tool,
  onTool,
}: {
  state: ScenarioState;
  areas: readonly StudyAreaItem[];
  /** Red base en su sitio real. */
  stations: readonly StationItem[];
  tool: Tool;
  onTool: (tool: Tool) => void;
}) {
  const m = t().scenario;
  const items = changeItems(state.scenario, stations, state);
  const f = state.shown === undefined ? undefined : figuresOf(state.shown);
  const reference = state.shown?.reference;
  return (
    <div className="coverage-panel">
      <h2>{m.panelTitle}</h2>
      <p className="coverage-panel__lead">{m.panelLead}</p>
      <ToolButtons tool={tool} onChange={onTool} />
      <ToolHint tool={tool} />

      <section>
        <h3>
          {m.changes} <span className="coverage-panel__count">{items.length}</span>
        </h3>
        <ChangesList items={items} empty={m.empty} />
        {f !== undefined && items.length > 0 && (
          <dl className="coverage-panel__result">
            <div>
              <dt>{m.gainsLabel}</dt>
              <dd>{f.gained}</dd>
            </div>
            <div>
              <dt>{m.losesLabel}</dt>
              <dd>{f.lost}</dd>
            </div>
          </dl>
        )}
        <NoEffectNote state={state} />
        <div className="coverage-panel__actions">
          <button type="button" className="button" disabled={!state.canUndo} onClick={state.undo}>
            {m.undo}
          </button>
          <button
            type="button"
            className="button"
            disabled={!hasChanges(state.scenario)}
            onClick={state.reset}
          >
            {m.reset}
          </button>
        </div>
      </section>

      <section className="coverage-panel__fields">
        <RadiusField radius={state.scenario.radius} onChange={state.setRadius} />
        <AreaField areas={areas} value={state.scenario.area} onChange={state.setArea} />
        <ScopeNotes />
      </section>

      <section>
        <CoverageLegend />
      </section>

      {state.shown !== undefined && (
        <section>
          <details>
            <summary>{m.assumptions}</summary>
            <Assumptions model={state.shown.model} />
          </details>
          {reference !== undefined && (
            <p className="note">{m.reference(formatDateTime(reference.at), reference.stations)}</p>
          )}
        </section>
      )}
    </div>
  );
}
