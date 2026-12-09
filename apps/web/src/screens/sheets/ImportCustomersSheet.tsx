import {
  customerRowsFromCsv,
  type CsvRowError,
  type CustomerImportResultDto,
  type CustomerImportRow,
} from '@lse/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { api } from '../../api/client';
import { Sheet } from '../../components/Sheet';
import { useToast } from '../../components/Toast';
import { Button, List, Section } from '../../components/ui';
import { saveFile } from '../business/format';

const SAMPLE = 'Name,Email,Phone,Address,Town,Postcode,Notes';

type Preview = CustomerImportResultDto & { problems: CsvRowError[]; rows: CustomerImportRow[] };

/**
 * S7: customers from a spreadsheet (owner). Paste or pick a CSV, see exactly who would be added,
 * who is already in the app and which lines have a problem, then import. Nothing is merged or
 * overwritten.
 */
export function ImportCustomersSheet(props: { open: boolean; onClose: () => void }) {
  const [csv, setCsv] = useState('');
  const [preview, setPreview] = useState<Preview | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const qc = useQueryClient();
  const toast = useToast();
  const run = useMutation({
    mutationFn: (input: { rows: CustomerImportRow[]; dryRun: boolean }) =>
      api<CustomerImportResultDto>('POST', '/customers/import', input),
  });
  const close = () => {
    setCsv('');
    setPreview(null);
    setFileError(null);
    run.reset();
    props.onClose();
  };
  const check = () => {
    const { rows, errors } = customerRowsFromCsv(csv);
    if (!rows.length) {
      setFileError(errors[0]?.message ?? 'No customers found in the file');
      return;
    }
    setFileError(null);
    run.mutate(
      { rows, dryRun: true },
      { onSuccess: (r) => setPreview({ ...r, problems: errors, rows }) },
    );
  };
  const apply = () =>
    preview &&
    run.mutate(
      { rows: preview.rows, dryRun: false },
      {
        onSuccess: (r) => {
          void qc.invalidateQueries({ queryKey: ['customers'] });
          toast.show(
            'Imported ' +
              r.added.length +
              (r.added.length === 1 ? ' customer' : ' customers') +
              (r.skipped.length ? ' · ' + r.skipped.length + ' already in the app' : ''),
          );
          close();
        },
      },
    );
  const left = preview
    ? [
        ...preview.skipped.map((s) => ({ row: s.row, title: s.name, why: s.reason })),
        ...preview.problems.map((p) => ({ row: p.row, title: 'Line ' + p.row, why: p.message })),
      ].sort((a, b) => a.row - b.row)
    : [];
  return (
    <Sheet
      open={props.open}
      title="Import Customers"
      onClose={close}
      action={
        preview ? (
          <Button
            variant="plain"
            onClick={apply}
            disabled={!preview.added.length}
            loading={run.isPending}
            style={{ fontWeight: 600 }}
          >
            Import
          </Button>
        ) : (
          <Button
            variant="plain"
            onClick={check}
            disabled={!csv.trim()}
            loading={run.isPending}
            style={{ fontWeight: 600 }}
          >
            Preview
          </Button>
        )
      }
    >
      {!preview ? (
        <>
          <Section
            footer={
              'From another app’s export, a CSV file, or rows copied straight out of Google Sheets or Excel and pasted here. Columns can be in any order; only a name is needed (or First name and Last name). Header, for example: ' +
              SAMPLE
            }
          >
            <List className="form-list">
              <li>
                <div className="row">
                  <textarea
                    className="field__input import-box"
                    aria-label="CSV"
                    placeholder={
                      SAMPLE +
                      '\nAnne Example,anne@example.com,01481 000000,1 Example Lane,Sark,GY10 1AA,'
                    }
                    value={csv}
                    onChange={(e) => setCsv(e.target.value)}
                    data-autofocus
                  />
                </div>
              </li>
            </List>
          </Section>
          <label className="btn btn--secondary btn--block" style={{ cursor: 'pointer' }}>
            Choose CSV file…
            <input
              type="file"
              accept=".csv,text/csv"
              hidden
              onChange={async (e) => {
                const f = e.target.files?.[0];
                if (f) setCsv(await f.text());
              }}
            />
          </label>
          <Button
            variant="plain"
            block
            onClick={() => void saveFile(SAMPLE + '\r\n', 'Customers template.csv')}
          >
            Get a Blank Template
          </Button>
          {(fileError || run.isError) && (
            <p className="field-error" role="alert">
              {fileError ?? run.error?.message}
            </p>
          )}
        </>
      ) : (
        <>
          <Section
            header="Nothing is saved yet"
            footer={
              preview.added.length
                ? 'Tap Import to add them. Customers already in the app are left as they are.'
                : 'Everyone in the file is already in the app, so there is nothing to add.'
            }
          >
            <List label="Import summary">
              <li>
                <div className="row">
                  <span className="row__main">
                    <span className="row__title">
                      {preview.added.length} to add · {left.length} left out
                    </span>
                  </span>
                </div>
              </li>
            </List>
          </Section>
          {preview.added.length > 0 && (
            <Section header="To add">
              <List label="Customers to add">
                {preview.added.slice(0, 100).map((a) => (
                  <li key={a.row}>
                    <div className="row">
                      <span className="row__main">
                        <span className="row__title">{a.name}</span>
                        <span className="row__sub">Line {a.row}</span>
                      </span>
                    </div>
                  </li>
                ))}
              </List>
            </Section>
          )}
          {left.length > 0 && (
            <Section header="Left out">
              <List label="Lines left out">
                {left.map((l) => (
                  <li key={l.row}>
                    <div className="row">
                      <span className="row__main">
                        <span className="row__title">{l.title}</span>
                        <span className="row__sub">
                          Line {l.row} · {l.why}
                        </span>
                      </span>
                    </div>
                  </li>
                ))}
              </List>
            </Section>
          )}
          <Button variant="secondary" block onClick={() => setPreview(null)}>
            Back to the file
          </Button>
        </>
      )}
    </Sheet>
  );
}
