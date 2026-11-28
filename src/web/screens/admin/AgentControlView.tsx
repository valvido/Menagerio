// Agents (design/screens/Agent-Control): everything the agent is doing live.
// Pause all and Stop all, the live cases with what each needs, the agents and
// tools switched on and off, and every action. Takes props and reaches no
// module, so it can be rendered alone; AgentControlScreen wires it.
import { useState, type KeyboardEvent } from "react";
import {
  AGENT_LABEL,
  AGENTS,
  describeCall,
  type ActionRow,
  type ActionStatus,
  type AgentKind,
  type AgentSwitch,
  type AgentToolInfo,
  type ToolMode,
} from "../../../domain/agents";
import { LEVELS } from "../../../domain/workflows";
import {
  Attn,
  Button,
  ButtonLink,
  Card,
  Chip,
  Display,
  Input,
  Inverse,
  Mono,
  Orb,
  Panel,
  Pill,
  SegmentedToggle,
  Switch,
  Tag,
  Text,
  TextLink,
  type PillTone,
} from "../../ui";
import {
  agentCounts,
  filterLive,
  toolSettingOf,
  type LiveCase,
  type LiveFilter,
  type LiveStatus,
  type ToolRow,
} from "./logic/agents";
import { ago, clockTime, dayAndTime } from "./logic/time";

export type CaseLabel = { guest: string; unit: string };

export type AgentControlViewProps = {
  now: Date;
  live: LiveCase[];
  /** Guest name and unit of each case, by case id. */
  labels: Map<string, CaseLabel>;
  switches: Record<AgentSwitch, boolean>;
  catalog: AgentToolInfo[];
  tools: ToolRow[];
  /** Every action, newest first. */
  log: ActionRow[];
  actionsLastHour: { done: number; undone: number };
  busy: boolean;
  error: string | null;
  onSwitch(agent: AgentSwitch, on: boolean): void;
  onStopAll(): void;
  onTool(tool: string, mode: ToolMode, maxPerStay: number | null): void;
  onPause(caseId: string): void;
  onResume(caseId: string): void;
  onTakeOver(caseId: string): void;
  onApprove(actionId: string): void;
};

const STATUS: Record<LiveStatus, { tone: PillTone; label: string }> = {
  approval: { tone: "needs", label: "Needs approval" },
  paused: { tone: "wait", label: "Paused" },
  off: { tone: "wait", label: "Agent off" },
  needs_you: { tone: "needs", label: "Needs you" },
  waiting: { tone: "wait", label: "Waiting on guest" },
  working: { tone: "progress", label: "Working" },
};

const LOG_TONE: Record<ActionStatus, PillTone> = {
  done: "done",
  waiting: "needs",
  stopped: "urgent",
  undone: "wait",
  refused: "urgent",
  suggested: "agent",
};

export function AgentControlView(props: AgentControlViewProps) {
  const { now, live, switches } = props;
  const counts = agentCounts(live);
  const [filter, setFilter] = useState<LiveFilter>("all");
  const [confirmStop, setConfirmStop] = useState(false);
  const held = live.flatMap((l) => l.held);
  const rows = filterLive(live, filter);

  return (
    <div className="agt-page">
      <header className="adm-head">
        <div className="adm-stack-8">
          <Mono size="sm" className="muted">
            {dayAndTime(now)} · everything the agent is doing right now
          </Mono>
          <Display size={48} as="h1">
            Agents
          </Display>
        </div>
        <div className="adm-row-8 adm-wrap">
          <Button
            disabled={props.busy}
            onClick={() => props.onSwitch("all", !switches.all)}
          >
            {switches.all ? "Pause all" : "Resume all"}
          </Button>
          {confirmStop ? (
            <span
              className="adm-row-8 adm-wrap"
              role="group"
              aria-label="Confirm Stop all"
            >
              <Text size="sm">
                Hand all {counts.live} live cases to people?
              </Text>
              <Button
                variant="danger"
                disabled={props.busy}
                onClick={() => {
                  setConfirmStop(false);
                  props.onStopAll();
                }}
              >
                Yes, stop all
              </Button>
              <Button variant="ghost" onClick={() => setConfirmStop(false)}>
                Cancel
              </Button>
            </span>
          ) : (
            <Button
              variant="danger"
              disabled={props.busy}
              onClick={() => setConfirmStop(true)}
            >
              Stop all · hand to people
            </Button>
          )}
        </div>
      </header>

      {props.error && (
        <Text role="alert" size="sm" className="ui-error">
          {props.error}
        </Text>
      )}

      <section aria-label="Now" className="adm-stats">
        <Inverse className="adm-stat agt-now">
          <Orb state={switches.all ? "think" : "idle"} size={36} />
          <Mono size="sm">
            {switches.all ? "Agent is on" : "All agents are paused"}
          </Mono>
          <Display size={48} as="span">
            {counts.live} live
          </Display>
          <Text size="sm">
            {counts.chat} chat · {counts.voice} voice · {counts.paused} paused
          </Text>
        </Inverse>
        <Card className="adm-stat">
          <Mono size="sm" className="muted">
            Actions last hour
          </Mono>
          <Display size={48} as="span">
            {props.actionsLastHour.done}
          </Display>
          <Text size="sm" tone="sec">
            {props.actionsLastHour.undone} undone by a person
          </Text>
        </Card>
        {held.length ? (
          <Attn className="adm-stat">
            <Mono size="sm" className="muted">
              Waiting for you
            </Mono>
            <Display size={48} as="span">
              {held.length}
            </Display>
            <Text size="sm" tone="sec">
              {[...new Set(held.map((h) => h.tool))].join(" · ")}
            </Text>
          </Attn>
        ) : (
          <Card className="adm-stat">
            <Mono size="sm" className="muted">
              Waiting for you
            </Mono>
            <Display size={48} as="span">
              0
            </Display>
            <Text size="sm" tone="sec">
              nothing held
            </Text>
          </Card>
        )}
        <Card className="adm-stat">
          <Mono size="sm" className="muted">
            Handed to people
          </Mono>
          <Display size={48} as="span">
            {live.filter((l) => l.status === "needs_you").length}
          </Display>
          <Text size="sm" tone="sec">
            open, nobody took them yet
          </Text>
        </Card>
      </section>

      <section aria-labelledby="agt-live" className="adm-stack-12">
        <div className="adm-between adm-wrap">
          <Display size={24} id="agt-live">
            Live now
          </Display>
          <div className="adm-row-8 adm-wrap" role="group" aria-label="Show">
            {(
              [
                ["all", "All", counts.live],
                ["approval", "Needs approval", counts.needsYou],
                ["voice", "Voice", counts.voice],
                ["paused", "Paused", counts.paused],
              ] as const
            ).map(([value, label, n]) => (
              <Chip
                key={value}
                shape="pill"
                size="sm"
                selected={filter === value}
                count={n}
                onClick={() => setFilter(value)}
              >
                {label}
              </Chip>
            ))}
          </div>
        </div>
        <Panel className="adm-table">
          <div
            className="agt-grid agt-grid-head mono-sm muted"
            aria-hidden="true"
          >
            <span>Guest</span>
            <span>Situation</span>
            <span>Doing now</span>
            <span>Next action</span>
            <span>Since</span>
            <span>Status</span>
            <span>Control</span>
          </div>
          {rows.length === 0 && (
            <Text tone="sec" className="agt-empty">
              {live.length
                ? "No case matches."
                : "The agent is working on no case right now."}
            </Text>
          )}
          <ul className="adm-plain" aria-label="Live cases">
            {rows.map((l) => (
              <LiveRow
                key={l.c.id}
                l={l}
                label={props.labels.get(l.c.id)}
                {...props}
              />
            ))}
          </ul>
        </Panel>
      </section>

      <div className="agt-cards">
        <Card className="agt-card" aria-labelledby="agt-agents">
          <div className="adm-between">
            <Display size={20} id="agt-agents">
              Agents
            </Display>
            <Text size="xs" tone="muted">
              off = cases go to people
            </Text>
          </div>
          {AGENTS.map((a) => (
            <AgentSwitchRow key={a} agent={a} {...props} />
          ))}
        </Card>

        <Card className="agt-card" aria-labelledby="agt-tools">
          <div className="adm-between">
            <Display size={20} id="agt-tools">
              What it may do
            </Display>
            <Text size="xs" tone="muted">
              ask = held for you
            </Text>
          </div>
          {props.catalog.length === 0 && (
            <Text size="sm" tone="sec">
              Loading the tools…
            </Text>
          )}
          {props.catalog.map((t) => (
            <ToolSettingRow
              key={`${t.name}:${toolSettingOf(props.tools, t.name).maxPerStay}`}
              info={t}
              setting={toolSettingOf(props.tools, t.name)}
              busy={props.busy}
              onTool={props.onTool}
            />
          ))}
        </Card>

        <Card className="agt-card">
          <Mono size="sm" className="muted">
            Stop all does this
          </Mono>
          <ul className="agt-list">
            <li>
              <Text size="sm">
                Switches every agent off: no new action, nothing more sent
              </Text>
            </li>
            <li>
              <Text size="sm">
                Tells each guest: “a colleague takes over now”
              </Text>
            </li>
            <li>
              <Text size="sm">
                Puts every live case in Needs you with a handover note, and
                dismisses what was held
              </Text>
            </li>
          </ul>
          <Text size="xs" tone="muted">
            Turn back on per agent above. Every stop is on the case’s timeline
            with who did it.
          </Text>
        </Card>
      </div>

      <section aria-labelledby="agt-log" className="adm-stack-12">
        <Display size={24} id="agt-log">
          Every action
        </Display>
        <Panel>
          {props.log.length === 0 && (
            <Text tone="sec" className="agt-empty">
              No actions yet.
            </Text>
          )}
          <ol className="adm-plain" aria-label="Every action">
            {props.log.slice(0, 60).map((r) => {
              const label = r.caseId ? props.labels.get(r.caseId) : undefined;
              return (
                <li key={r.key} className="row agt-log-row">
                  <Mono size="sm" className="muted">
                    {clockTime(r.at)}
                  </Mono>
                  <Mono>{r.tool ?? "agent"}</Mono>
                  <Text size="sm" tone="sec">
                    {label
                      ? `${label.guest} · `
                      : r.caseId
                        ? `${r.caseId} · `
                        : ""}
                    {r.summary}
                  </Text>
                  <span>
                    <Pill tone={LOG_TONE[r.status]}>{r.status}</Pill>
                  </span>
                </li>
              );
            })}
          </ol>
        </Panel>
      </section>
    </div>
  );
}

function LiveRow({
  l,
  label,
  now,
  busy,
  onPause,
  onResume,
  onTakeOver,
  onApprove,
}: { l: LiveCase; label: CaseLabel | undefined } & AgentControlViewProps) {
  const guest = label?.guest ?? "Guest";
  const watch = `/admin/agents/${l.c.id}`;
  const first = l.held[0];
  const Wrap = l.status === "approval" ? Attn : "div";
  return (
    <li>
      <Wrap className="agt-grid agt-row">
        <span className="adm-stack-2">
          <TextLink to={watch}>{guest}</TextLink>
          <Text size="xs" tone="muted">
            {l.c.id}
            {label ? ` · ${label.unit}` : ""}
          </Text>
        </span>
        <span className="adm-stack-2">
          <Text size="sm">{l.c.title}</Text>
          <Text size="xs" tone="muted">
            {l.channel === "voice" ? "Voice" : "Chat"} ·{" "}
            <Tag>{LEVELS[l.c.agent_level ?? "balanced"].label}</Tag>
          </Text>
        </span>
        <Text size="sm" tone="sec">
          {l.doing ?? "—"}
        </Text>
        <span className="adm-stack-4">
          {first ? (
            <>
              <Text size="sm">{describeCall(first.tool, first.args)}</Text>
              <Text size="xs" tone="sec">
                {first.why}
              </Text>
              <span className="adm-row-8">
                <Button
                  size="sm"
                  variant="brand"
                  disabled={busy}
                  onClick={() => onApprove(first.id)}
                  aria-label={`Approve ${first.tool} for ${guest}`}
                >
                  Approve
                </Button>
                <ButtonLink
                  size="sm"
                  to={watch}
                  aria-label={`Change ${first.tool} for ${guest}`}
                >
                  Change
                </ButtonLink>
              </span>
            </>
          ) : (
            <Text size="sm" tone="sec">
              {l.status === "paused"
                ? "Paused, does nothing"
                : l.status === "off"
                  ? "Agent off, cases go to people"
                  : "—"}
            </Text>
          )}
        </span>
        <Mono size="sm" className="muted">
          {ago(l.c.created_at, now)}
        </Mono>
        <span>
          <Pill tone={STATUS[l.status].tone}>{STATUS[l.status].label}</Pill>
        </span>
        <span className="adm-row-8">
          <ButtonLink size="sm" to={watch} aria-label={`Watch ${guest}`}>
            Watch
          </ButtonLink>
          {l.c.agent_paused_at ? (
            <Button
              size="sm"
              disabled={busy}
              onClick={() => onResume(l.c.id)}
              aria-label={`Resume the agent for ${guest}`}
            >
              Resume
            </Button>
          ) : (
            <Button
              size="sm"
              disabled={busy}
              onClick={() => onPause(l.c.id)}
              aria-label={`Pause the agent for ${guest}`}
            >
              Pause
            </Button>
          )}
          <Button
            size="sm"
            variant="danger"
            disabled={busy}
            onClick={() => onTakeOver(l.c.id)}
            aria-label={`Stop and take over ${guest}`}
          >
            Take over
          </Button>
        </span>
      </Wrap>
    </li>
  );
}

function AgentSwitchRow({
  agent,
  live,
  switches,
  busy,
  onSwitch,
}: { agent: AgentKind } & AgentControlViewProps) {
  const label = AGENT_LABEL[agent];
  const n =
    agent === "guest_chat"
      ? live.filter((l) => l.channel === "chat").length
      : agent === "voice"
        ? live.filter((l) => l.channel === "voice").length
        : null;
  return (
    <div className="agt-setting">
      <span className="adm-stack-2" style={{ flex: 1 }}>
        <Text size="sm" style={{ fontWeight: 500 }}>
          {label.name}
        </Text>
        <Text size="xs" tone="muted">
          {label.does}
        </Text>
        {n !== null && (
          <Mono size="sm" className="muted">
            {n} live
          </Mono>
        )}
      </span>
      <Switch
        label={label.name}
        on={switches[agent]}
        disabled={busy}
        onChange={(on) => onSwitch(agent, on)}
      />
    </div>
  );
}

const firstSentence = (text: string) => text.split(/(?<=\.)\s/)[0];

function ToolSettingRow({
  info,
  setting,
  busy,
  onTool,
}: {
  info: AgentToolInfo;
  setting: { mode: ToolMode; maxPerStay: number | null };
  busy: boolean;
  onTool: AgentControlViewProps["onTool"];
}) {
  const [limit, setLimit] = useState(
    setting.maxPerStay === null ? "" : String(setting.maxPerStay),
  );
  const saved = setting.maxPerStay === null ? "" : String(setting.maxPerStay);
  const valid =
    limit === "" || (/^\d{1,3}$/.test(limit) && Number(limit) <= 100);
  const saveLimit = () => {
    if (!valid || limit === saved) return;
    onTool(info.name, setting.mode, limit === "" ? null : Number(limit));
  };
  // A tool that keeps guests answered (reply, handToPerson) is never off or limited.
  const modes = [
    { value: "on", label: "On" },
    ...(info.mayAsk ? [{ value: "ask", label: "Ask" }] : []),
    ...(info.alwaysOn ? [] : [{ value: "off", label: "Off" }]),
  ] as { value: ToolMode; label: string }[];
  return (
    <div className="agt-setting agt-tool">
      <span className="adm-stack-2" style={{ flex: "1 1 160px" }}>
        <Mono>{info.name}</Mono>
        <Text size="xs" tone="muted">
          {firstSentence(info.description)}
          {info.alwaysOn
            ? " · always on, so no guest is left without an answer"
            : setting.maxPerStay !== null
              ? ` · max ${setting.maxPerStay} per stay`
              : ""}
        </Text>
      </span>
      {modes.length > 1 && (
        <SegmentedToggle<ToolMode>
          label={`${info.name} may`}
          size="sm"
          value={setting.mode}
          options={modes}
          onChange={(mode) =>
            !busy &&
            mode !== setting.mode &&
            onTool(info.name, mode, setting.maxPerStay)
          }
        />
      )}
      {!info.alwaysOn && (
        <Input
          label={`${info.name} max per stay`}
          hideLabel
          size="sm"
          inputMode="numeric"
          placeholder="no limit"
          className="agt-limit"
          value={limit}
          error={valid ? undefined : "0 to 100"}
          onChange={(e) => setLimit(e.target.value.trim())}
          onBlur={saveLimit}
          onKeyDown={(e: KeyboardEvent<HTMLInputElement>) =>
            e.key === "Enter" && saveLimit()
          }
        />
      )}
    </div>
  );
}
