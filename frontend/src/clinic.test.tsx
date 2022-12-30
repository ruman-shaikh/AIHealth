import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { Badge, Patient } from './common';
import { volume } from './Clinic';
import { shift, Workspace } from './api';

test('calendar navigation is independent of DST', () => {
  expect(shift('2024-03-01', -1)).toBe('2024-02-29');
  expect(shift('2024-12-31', 1)).toBe('2025-01-01');
});
test('counts completed visits on full days, excluding today and cancelled visits', () => {
  const visits = ['2022-12-03', '2022-12-10', '2022-12-10', '2022-12-11'].map((date, id) => ({
    date,
    id,
    status: id === 1 ? 'Cancelled' : 'Completed',
    patient: 'p',
    reason: 'Exam',
    time: '09:00',
  }));
  const data: Workspace = { visits, tasks: [], patients: [], today: '2022-12-11' };
  expect(volume(data, 7)[6]).toEqual({ date: '2022-12-10', Visits: 1, Previous: 1 });
});
test('patient name opens the record by stable ID', () => {
  render(
    <MemoryRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
      <Patient
        p={{
          id: 'AH-1042',
          name: 'Olivia Bennett',
          age: 40,
          sex: 'Female',
          dob: '1982-01-01',
          phone: '',
        }}
      />
    </MemoryRouter>,
  );
  expect(screen.getByRole('link').getAttribute('href')).toBe('/patients/AH-1042');
});
test('appointment status has a text label', () => {
  render(<Badge value="Checked in" />);
  expect(screen.getByText('Checked in')).toBeTruthy();
});
