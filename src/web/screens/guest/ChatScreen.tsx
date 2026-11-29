import {
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import { useSearchParams } from "react-router";
import type { LiveRows, Row } from "../../live";
import { uploadPhoto } from "../../api";
import { shrinkPhoto, StoredPhotos } from "../../photos";
import {
  Bubble,
  Button,
  ButtonLink,
  Card,
  Icon,
  Input,
  Mono,
  Orb,
  PhoneLayout,
  PhotoPicker,
  PhotoStrip,
  SysLine,
  Text,
  TypingBubble,
} from "../../ui";
import { voice } from "../../voice";
import {
  agentThinking,
  AGENT_NAME,
  asksIfInside,
  chatItems,
  INSIDE_REPLIES,
  newPending,
  type EventRow,
  type Pending,
} from "./chat";
import { roomFor, toSend, type Attachment } from "./attachments";
import type { EscalationEvent } from "./escalation";
import type { Outbox } from "./outbox";
import { ASK_FOR_PERSON, usePersonOffer } from "./usePersonOffer";
import { timeLabel } from "./stay";

type Props = {
  /** The guest app's top bar. */
  top: ReactNode;
  messages: LiveRows<Row<"messages">>;
  /** Messages on their way; held by StayScreen so they outlive this tab. */
  outbox: Outbox;
  pending: readonly Pending[];
  events: (EventRow & Pick<EscalationEvent, "kind">)[];
};

/** After this long the header says the agent is still on it, so a slow answer does not look like a dead chat. */
const SLOW_MS = 15_000;

/** True once `on` has stayed true for `ms`; false again as soon as it turns false. */
function useLongerThan(on: boolean, ms: number): boolean {
  const [long, setLong] = useState(false);
  useEffect(() => {
    if (!on) return;
    const timer = setTimeout(() => setLong(true), ms);
    return () => {
      clearTimeout(timer);
      setLong(false);
    };
  }, [on, ms]);
  return on && long;
}

/** How far back "Talk to a person" looks: the latest messages of the chat. */
const OFFER_WINDOW = 10;

/** What the quick requests on Your stay start the chat with. */
const ASK: Record<string, string> = {
  extend: "I’d like to extend my stay. Is that possible?",
  "late-checkout": "Could I check out later on my last day?",
  person: ASK_FOR_PERSON,
};

const DOOR_TITLE = {
  remote: "Door opened remotely",
  backup_key: "Backup key",
} as const;

/** Chat with the agent (or the colleague who took over), live. */
export function ChatScreen({ top, messages, events, outbox, pending }: Props) {
  const [params] = useSearchParams();
  const [draft, setDraft] = useState(() => ASK[params.get("ask") ?? ""] ?? "");
  const endRef = useRef<HTMLDivElement>(null);

  const items = chatItems(messages.rows, events, pending);
  const thinking = agentThinking(messages.rows, pending);
  const slow = useLongerThan(thinking, SLOW_MS);
  const visible = messages.rows.filter((m) => m.visibility === "guest");
  const person = usePersonOffer(
    messages.rows,
    events,
    visible.at(-OFFER_WINDOW)?.created_at,
  );

  useEffect(() => {
    endRef.current?.scrollIntoView?.({ block: "end" });
  }, [items.length, thinking]);

  const [attached, setAttached] = useState<Attachment[]>([]);
  const [tooMany, setTooMany] = useState(false);
  const outgoing = toSend(draft, attached);
  const uploading = attached.some((a) => a.state === "uploading");

  const say = (text: string) =>
    outbox.add(newPending(messages.rows, pending, crypto.randomUUID(), text));
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!outgoing) return;
    outbox.add({
      ...newPending(messages.rows, pending, crypto.randomUUID(), outgoing.text),
      photos: outgoing.photos,
      previews: outgoing.previews,
    });
    setDraft("");
    // Failed photos were not sent: their previews go. Sent ones stay on the message on its way.
    for (const a of attached)
      if (a.state === "failed") URL.revokeObjectURL(a.preview);
    setAttached([]);
    setTooMany(false);
  };
  const change = (key: string, update: Partial<Attachment>) =>
    setAttached((list) =>
      list.map((a) => (a.key === key ? { ...a, ...update } : a)),
    );
  const attach = (files: File[]) => {
    const room = roomFor(attached, files.length);
    setTooMany(room < files.length);
    const added = files
      .slice(0, room)
      .map((file) => ({
        file,
        attachment: {
          key: crypto.randomUUID(),
          preview: URL.createObjectURL(file),
          state: "uploading" as const,
        },
      }));
    setAttached((list) => [...list, ...added.map((a) => a.attachment)]);
    for (const { file, attachment } of added) {
      shrinkPhoto(file)
        .then(uploadPhoto)
        .then(
          (path) => change(attachment.key, { state: "ready", path }),
          () => change(attachment.key, { state: "failed" }),
        );
    }
  };
  const detach = (key: string) => {
    setAttached((list) => {
      const gone = list.find((a) => a.key === key);
      if (gone) URL.revokeObjectURL(gone.preview);
      return list.filter((a) => a.key !== key);
    });
    setTooMany(false);
  };
  const failed = attached.some((a) => a.state === "failed");
  const askForPerson = () => {
    person.markAsked();
    outbox.add(
      newPending(messages.rows, pending, crypto.randomUUID(), ASK_FOR_PERSON),
    );
  };

  return (
    <PhoneLayout
      scroll="page"
      header={
        <>
          {top}
          <div
            style={{
              padding: "8px 16px 12px",
              display: "flex",
              alignItems: "center",
              gap: 12,
              borderBottom: "1px solid var(--divider)",
            }}
          >
            <Orb
              state={thinking ? "think" : "listen"}
              size={36}
              label={thinking ? `${AGENT_NAME} is thinking` : undefined}
            />
            <span style={{ flex: 1, display: "flex", flexDirection: "column" }}>
              <span style={{ fontWeight: 500 }}>{AGENT_NAME}</span>
              <Text size="xs" tone="muted">
                {slow
                  ? "Still working on it…"
                  : thinking
                    ? "Thinking…"
                    : "Replies in seconds · any language"}
              </Text>
            </span>
            <ButtonLink
              to="/stay/voice"
              variant="primary"
              size="sm"
              onClick={() => voice.prepare()}
            >
              Call
            </ButtonLink>
          </div>
        </>
      }
      footer={
        <form
          onSubmit={submit}
          style={{
            display: "flex",
            flexDirection: "column",
            gap: 8,
            padding: "2px 4px",
          }}
        >
          {attached.length > 0 && (
            <PhotoStrip
              size={64}
              onRemove={detach}
              photos={attached.map((a, i) => ({
                key: a.key,
                url: a.preview,
                alt: `Photo ${i + 1}${a.state === "uploading" ? ", uploading" : a.state === "failed" ? ", could not be attached" : ""}`,
                ...(a.state === "ready" ? {} : { state: a.state }),
              }))}
            />
          )}
          {(failed || tooMany) && (
            <Text size="xs" tone="sec" role="alert">
              {tooMany
                ? "Up to 4 photos per message."
                : "A photo could not be attached. Remove it and try again."}
            </Text>
          )}
          <div style={{ display: "flex", gap: 8, alignItems: "flex-end" }}>
            <PhotoPicker
              onPick={attach}
              variant="secondary"
              disabled={attached.length >= 4}
              style={{
                borderRadius: "50%",
                width: 44,
                height: 44,
                flex: "none",
              }}
            />
            <Input
              label="Message"
              hideLabel
              placeholder={`Message ${AGENT_NAME}`}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              maxLength={4000}
              autoComplete="off"
              style={{ flex: 1 }}
            />
            {draft.trim() || attached.length > 0 ? (
              <Button
                type="submit"
                variant="primary"
                icon={<Icon name="forward" />}
                label={uploading ? "Send (waiting for photos)" : "Send"}
                disabled={!outgoing}
                style={{ borderRadius: "50%", width: 44, height: 44 }}
              />
            ) : (
              <ButtonLink
                to="/stay/voice"
                variant="primary"
                icon={<Icon name="mic" />}
                label="Talk instead"
                onClick={() => voice.prepare()}
                style={{ borderRadius: "50%", width: 44, height: 44 }}
              />
            )}
          </div>
        </form>
      }
    >
      <div
        role="log"
        aria-label="Conversation"
        style={{
          padding: 16,
          display: "flex",
          flexDirection: "column",
          gap: 12,
          flex: 1,
        }}
      >
        {items.length === 0 && messages.loading && (
          <Text tone="muted" style={{ alignSelf: "center" }}>
            Loading your messages…
          </Text>
        )}
        {items.length === 0 && !messages.loading && messages.error && (
          <span
            role="alert"
            style={{
              alignSelf: "center",
              display: "flex",
              alignItems: "center",
              gap: 8,
            }}
          >
            <Text tone="sec">Couldn’t load your messages.</Text>
            <Button size="sm" variant="ghost" onClick={messages.reload}>
              Try again
            </Button>
          </span>
        )}
        {items.length === 0 && !messages.loading && !messages.error && (
          <Bubble from="agent" style={{ maxWidth: 290 }}>
            Hi, I’m {AGENT_NAME}. Tell me what’s wrong or what you need, in any
            language, and I’ll sort it out.
          </Bubble>
        )}
        {items.map((item) =>
          item.kind === "line" ? (
            <SysLine key={item.id}>{item.text}</SysLine>
          ) : item.kind === "door" ? (
            <Card
              key={item.id}
              as="div"
              role="article"
              aria-label={`${DOOR_TITLE[item.how]}, ${timeLabel(item.at)}`}
              style={{
                alignSelf: "flex-start",
                maxWidth: 290,
                padding: 14,
                borderRadius: 16,
                display: "flex",
                gap: 12,
                alignItems: "flex-start",
              }}
            >
              <span
                aria-hidden="true"
                style={{
                  width: 28,
                  height: 28,
                  borderRadius: "50%",
                  flex: "none",
                  display: "grid",
                  placeItems: "center",
                  background: "var(--text-default)",
                  color: "var(--background)",
                }}
              >
                <Icon
                  name={item.how === "remote" ? "check" : "key"}
                  size={14}
                />
              </span>
              <span
                style={{ display: "flex", flexDirection: "column", gap: 2 }}
              >
                <span style={{ fontWeight: 500 }}>{DOOR_TITLE[item.how]}</span>
                <Text size="sm" tone="sec">
                  {item.text}
                </Text>
                <Mono size="sm" className="muted">
                  {timeLabel(item.at)}
                </Mono>
              </span>
            </Card>
          ) : item.kind === "message" && item.photos.length > 0 ? (
            <div
              key={item.id}
              role="article"
              aria-label={`${item.author}, ${timeLabel(item.at)}`}
              style={{
                alignSelf: item.from === "guest" ? "flex-start" : "flex-end",
                display: "flex",
                flexDirection: "column",
                gap: 4,
                alignItems: item.from === "guest" ? "flex-start" : "flex-end",
                maxWidth: 290,
              }}
            >
              <StoredPhotos
                paths={item.photos}
                alt={item.from === "guest" ? "Your photo" : "Photo"}
                size={item.photos.length === 1 ? 200 : 96}
              />
              {item.text && <Bubble from={item.from}>{item.text}</Bubble>}
            </div>
          ) : item.kind === "message" ? (
            <Bubble
              key={item.id}
              from={item.from}
              role="article"
              aria-label={`${item.author}, ${timeLabel(item.at)}`}
              style={{ maxWidth: 290 }}
            >
              {item.from === "human" && (
                <Text size="xs" tone="muted" as="div">
                  {item.author}
                </Text>
              )}
              {item.text}
            </Bubble>
          ) : (
            <div
              key={item.id}
              style={{
                alignSelf: "flex-start",
                display: "flex",
                flexDirection: "column",
                gap: 4,
                maxWidth: 290,
              }}
            >
              {item.previews.length > 0 && (
                <PhotoStrip
                  size={item.previews.length === 1 ? 200 : 96}
                  style={{ opacity: item.state === "failed" ? 0.6 : 0.85 }}
                  photos={item.previews.map((url, i) => ({
                    key: url,
                    url,
                    alt: `Your photo ${i + 1}, sending`,
                  }))}
                />
              )}
              {item.text && (
                <Bubble
                  from="guest"
                  role="article"
                  aria-label="You, sending"
                  style={{ opacity: item.state === "failed" ? 0.6 : 0.85 }}
                >
                  {item.text}
                </Bubble>
              )}
              {item.state === "failed" && (
                <span
                  role="alert"
                  style={{ display: "flex", alignItems: "center", gap: 8 }}
                >
                  <Text size="xs" tone="sec">
                    Not sent.
                  </Text>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => outbox.retry(item.id)}
                  >
                    Try again
                  </Button>
                </span>
              )}
            </div>
          ),
        )}
        {thinking && <TypingBubble />}
        {asksIfInside(items) && (
          <div
            role="group"
            aria-label="Quick replies"
            style={{
              display: "flex",
              flexWrap: "wrap",
              gap: 8,
              alignSelf: "flex-end",
              justifyContent: "flex-end",
            }}
          >
            {INSIDE_REPLIES.map((reply) => (
              <Button
                key={reply}
                size="sm"
                variant={reply === INSIDE_REPLIES[0] ? "primary" : "secondary"}
                onClick={() =>
                  reply === "Talk to a person" ? askForPerson() : say(reply)
                }
              >
                {reply}
              </Button>
            ))}
          </div>
        )}
        {person.offer && !thinking && !asksIfInside(items) && (
          <Button
            size="sm"
            variant="brand"
            className="guest-person"
            onClick={askForPerson}
            style={{ alignSelf: "flex-end" }}
          >
            Talk to a person
          </Button>
        )}
        <span className="ui-vh" role="status">
          {slow
            ? `${AGENT_NAME} is still working on it`
            : thinking
              ? `${AGENT_NAME} is writing`
              : ""}
        </span>
        <div ref={endRef} />
      </div>
    </PhoneLayout>
  );
}
