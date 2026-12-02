import { useEffect, useRef, useState } from 'react';
import type { SystemStageKey } from '@lse/shared';
import { useJobStages, useMe } from '../../api/hooks';
import { useAddPhoto } from '../../api/jobDetail';
import { useChangeStage } from '../../components/Stage';
import { Sheet } from '../../components/Sheet';
import { useToast } from '../../components/Toast';
import { Button, List, Section, TextField } from '../../components/ui';

const HEIGHT = 180;

/**
 * The customer signs on the screen to say the work is done. Saved with the job's photos (so it
 * works with no signal, like a photo) as a picture captioned "Signed off by …".
 */
/** Work stages a sign-off can finish: the job then moves to To Invoice if asked. */
const WORKING: (SystemStageKey | null)[] = ['unassigned', 'assigned', 'scheduled', 'in_progress'];

export function SignatureSheet(props: {
  job: { id: string; number: string; stage?: { systemKey: SystemStageKey | null } };
  onClose: () => void;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const drawing = useRef<{ x: number; y: number } | null>(null);
  const [inked, setInked] = useState(false);
  const [name, setName] = useState('');
  const add = useAddPhoto();
  const toast = useToast();
  // Off unless ticked each time (Q54): signing doesn't move the job by itself.
  const [finish, setFinish] = useState(false);
  const role = useMe().data?.role;
  const toInvoice = useJobStages().data?.find((s) => s.systemKey === 'to_invoice');
  const { change } = useChangeStage();
  const canFinish =
    !!toInvoice &&
    (role === 'owner' || role === 'staff') &&
    !!props.job.stage &&
    WORKING.includes(props.job.stage.systemKey);

  // Size the drawing surface to the sheet, sharp on high-density screens.
  useEffect(() => {
    const c = canvas.current;
    if (!c) return;
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    const width = c.clientWidth;
    c.width = Math.round(width * ratio);
    c.height = Math.round(HEIGHT * ratio);
    const ctx = c.getContext('2d')!;
    ctx.scale(ratio, ratio);
    clear(ctx, width);
  }, []);

  const ctx = () => canvas.current!.getContext('2d')!;
  const at = (e: React.PointerEvent) => {
    const r = canvas.current!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };

  const ready = inked && !!name.trim();
  const save = () => {
    if (!ready || add.isPending) return;
    const c = canvas.current!;
    const dataUrl = c.toDataURL('image/jpeg', 0.85);
    const when = new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium' }).format(new Date());
    add.mutate(
      {
        job: props.job,
        dataUrl,
        width: c.width,
        height: c.height,
        caption: `Signed off by ${name.trim()}, ${when}`,
      },
      {
        onSuccess: (r) => {
          if (finish && canFinish && toInvoice) change(props.job, toInvoice);
          toast.show(
            r.queued
              ? `No signal: the sign-off for job ${props.job.number} is saved on this phone and will upload when you’re back online.`
              : 'Sign-off saved with the job’s photos',
          );
          props.onClose();
        },
      },
    );
  };

  return (
    <Sheet
      open
      title="Customer Sign-off"
      onClose={props.onClose}
      action={
        <Button
          variant="plain"
          onClick={save}
          disabled={!ready}
          loading={add.isPending}
          style={{ fontWeight: 600 }}
        >
          Save
        </Button>
      }
    >
      <p className="sheet-hint">
        Hand the phone over: the customer signs below to say job {props.job.number} is finished.
      </p>
      <div className="signature">
        <canvas
          ref={canvas}
          className="signature__pad"
          style={{ height: HEIGHT }}
          role="img"
          aria-label={inked ? 'Signature' : 'Sign here'}
          data-testid="signature-pad"
          onPointerDown={(e) => {
            try {
              e.currentTarget.setPointerCapture(e.pointerId);
            } catch {
              // Not every pointer can be captured (e.g. a synthetic one); drawing still works.
            }
            drawing.current = at(e);
            const p = drawing.current;
            const c = ctx();
            c.beginPath();
            c.arc(p.x, p.y, 1.2, 0, Math.PI * 2);
            c.fill();
          }}
          onPointerMove={(e) => {
            const from = drawing.current;
            if (!from) return;
            const to = at(e);
            const c = ctx();
            c.beginPath();
            c.moveTo(from.x, from.y);
            c.lineTo(to.x, to.y);
            c.stroke();
            drawing.current = to;
            setInked(true);
          }}
          onPointerUp={() => (drawing.current = null)}
          onPointerCancel={() => (drawing.current = null)}
        />
        {!inked && (
          <span className="signature__hint" aria-hidden>
            Sign here
          </span>
        )}
      </div>
      <div className="signature__actions">
        <Button
          variant="plain"
          disabled={!inked}
          onClick={() => {
            clear(ctx(), canvas.current!.clientWidth);
            setInked(false);
          }}
        >
          Clear
        </Button>
      </div>
      <Section footer="Saved as a picture with the job’s photos, with the name and today’s date.">
        <List className="form-list">
          <TextField
            label="Name"
            placeholder="Who signed"
            autoComplete="off"
            maxLength={120}
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </List>
      </Section>
      {canFinish && (
        <Section footer="Only if the work is done: the office then sees it under Ready to invoice.">
          <List>
            <li>
              <label className="row">
                <span className="row__main">
                  <span className="row__title">Move the job to To Invoice</span>
                </span>
                <input
                  type="checkbox"
                  role="switch"
                  className="switch"
                  checked={finish}
                  onChange={(e) => setFinish(e.target.checked)}
                />
              </label>
            </li>
          </List>
        </Section>
      )}
      {add.error && (
        <p className="field-error" role="alert">
          {add.error.message}
        </p>
      )}
    </Sheet>
  );
}

function clear(ctx: CanvasRenderingContext2D, width: number) {
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, width, HEIGHT);
  ctx.fillStyle = '#111';
  ctx.strokeStyle = '#111';
  ctx.lineWidth = 2.4;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
}
