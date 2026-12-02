import { useEffect, useRef, useState } from 'react';
import { useAddPhoto } from '../../api/jobDetail';
import { Sheet } from '../../components/Sheet';
import { useToast } from '../../components/Toast';
import { Button, List, Section, TextField } from '../../components/ui';

const HEIGHT = 180;

/**
 * The customer signs on the screen to say the work is done. Saved with the job's photos (so it
 * works with no signal, like a photo) as a picture captioned "Signed off by …".
 */
export function SignatureSheet(props: {
  job: { id: string; number: string };
  onClose: () => void;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const drawing = useRef<{ x: number; y: number } | null>(null);
  const [inked, setInked] = useState(false);
  const [name, setName] = useState('');
  const add = useAddPhoto();
  const toast = useToast();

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
