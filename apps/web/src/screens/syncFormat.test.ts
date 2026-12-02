import { describe, expect, it } from 'vitest';
import { describeAction } from './syncFormat';

describe('describeAction', () => {
  it('names timer actions and offline creates', () => {
    expect(describeAction('/jobs/abc/timer/start')).toBe('Timer started');
    expect(describeAction('/jobs/abc/timer/stop')).toBe('Timer stopped');
    expect(describeAction('/customers')).toBe('New customer');
    expect(describeAction('/quotes')).toBe('New quote');
    expect(describeAction('/jobs')).toBe('New job');
    expect(describeAction('/something/else')).toBe('Change');
  });
  it('names bookings and assignments made with no signal', () => {
    expect(describeAction('/jobs/abc/appointments')).toBe('Appointment booked');
    expect(describeAction('/appointments/abc', 'PATCH')).toBe('Appointment moved');
    expect(describeAction('/jobs/abc/assignees')).toBe('Person assigned');
    expect(describeAction('/jobs/abc/assignees/u1', 'DELETE')).toBe('Person taken off the job');
  });
  it('names time, materials and notes added with no signal', () => {
    expect(describeAction('/jobs/abc/timesheets')).toBe('Time logged');
    expect(describeAction('/jobs/abc/photos')).toBe('Photo added');
    expect(describeAction('/customers/abc/sites')).toBe('Site added');
    expect(describeAction('/customers/abc/contacts')).toBe('Contact added');
    expect(describeAction('/sites/abc', 'PATCH')).toBe('Site changed');
    expect(describeAction('/contacts/abc', 'PATCH')).toBe('Contact changed');
    expect(describeAction('/contacts/abc', 'DELETE')).toBe('Contact deleted');
    expect(describeAction('/jobs/abc/lines')).toBe('Material added');
    expect(describeAction('/jobs/abc/notes')).toBe('Note added');
  });
});
