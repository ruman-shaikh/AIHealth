import { useNavigate } from 'react-router-dom';
import { AgGridReact } from 'ag-grid-react';
import { ColDef } from 'ag-grid-community';
import 'ag-grid-community/styles/ag-grid.css';
import 'ag-grid-community/styles/ag-theme-quartz.css';
import { clinicalData, Person } from './api';
import { Patient } from './common';
const columns: ColDef[] = [
  {
    field: 'name',
    headerName: 'Patient',
    cellRenderer: ({ data }: { data: Person }) => <Patient p={data} />,
    minWidth: 235,
    flex: 2,
  },
  { field: 'age', width: 90 },
  { field: 'sex', width: 130 },
  { field: 'phone', minWidth: 150, flex: 1 },
  { field: 'last', headerName: 'Last visit', minWidth: 145, flex: 1 },
  { field: 'open', headerName: 'Open tasks', width: 135 },
];
export default function Directory({ search }: { search: string }) {
  const { patients, visits, tasks } = clinicalData();
  const nav = useNavigate();
  const rows = patients
    .filter((p) => (p.name + ' ' + p.id).toLowerCase().includes(search.trim().toLowerCase()))
    .map((p) => ({
      ...p,
      last: visits.filter((v) => v.patient === p.id && v.status === 'Completed').pop()?.date || '—',
      open: tasks.filter((t) => !t.completed && t.patient === p.id).length,
    }));
  return (
    <div className="ag-theme-quartz directory">
      <AgGridReact
        rowData={rows}
        columnDefs={columns}
        rowHeight={64}
        pagination
        paginationPageSize={10}
        paginationPageSizeSelector={false}
        domLayout="autoHeight"
        onRowClicked={({ data, event }) => {
          if (!(event?.target as HTMLElement)?.closest('a')) nav('/patients/' + data.id);
        }}
      />
    </div>
  );
}
