import { useMemo, useState } from 'react';
import { useForm } from 'react-hook-form';
import {
  Users,
  Table2,
  Plus,
  Search,
  Pencil,
  Trash2,
  Baby,
} from 'lucide-react';
import { PageHeader } from '@/components/ui/PageHeader';
import { Modal } from '@/components/ui/Modal';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { EmptyState } from '@/components/ui/EmptyState';
import { useToast } from '@/components/ui/Toast';
import { useInvitations, useGuests, useTables, useBeverages, useSettings, useRsvps } from '@/hooks/useLiveData';
import { useStore } from '@/store/StoreContext';
import { uuid } from '@/lib/id';
import type { Guest } from '@/types';

interface FormValues {
  invitationId: string;
  firstName: string;
  lastName: string;
  tableId: string;
  seatNumber: number | '';
  beverageId: string;
  isChild: boolean;
}

export function GuestsScreen() {
  const invitations = useInvitations();
  const guests = useGuests();
  const tables = useTables();
  const beverages = useBeverages();
  const settings = useSettings();
  const { show } = useToast();
  const rsvps = useRsvps();
  const { addGuest, updateGuest, deleteGuest, markRsvpReviewed } = useStore();

  const [search, setSearch] = useState('');
  const [filterInv, setFilterInv] = useState('');
  const [editing, setEditing] = useState<Guest | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<'invitation' | 'table'>('invitation');

  const { register, handleSubmit, reset, watch, formState: { errors } } = useForm<FormValues>();

  const invById = useMemo(() => new Map(invitations.map((i) => [i.id, i])), [invitations]);
  const tableById = useMemo(() => new Map(tables.map((t) => [t.id, t])), [tables]);
  const bevById = useMemo(() => new Map(beverages.map((b) => [b.id, b])), [beverages]);
  const rsvpByInv = useMemo(() => new Map(rsvps.map((r) => [r.invitationId, r])), [rsvps]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return guests.filter((g) => {
      if (filterInv && g.invitationId !== filterInv) return false;
      if (!q) return true;
      const inv = invById.get(g.invitationId);
      return (
        g.firstName.toLowerCase().includes(q) ||
        g.lastName.toLowerCase().includes(q) ||
        inv?.familyName.toLowerCase().includes(q) ||
        inv?.invitationNumber.toLowerCase().includes(q)
      );
    });
  }, [guests, search, filterInv, invById]);

  const invitationGroups = useMemo(() => {
    const grouped = new Map<string, Guest[]>();
    for (const guest of filtered) {
      const group = grouped.get(guest.invitationId) ?? [];
      group.push(guest);
      grouped.set(guest.invitationId, group);
    }

    return [...grouped.entries()]
      .map(([invitationId, groupGuests]) => {
        const sortedGuests = [...groupGuests].sort((a, b) => {
          const tableA = a.tableId ? tableById.get(a.tableId)?.name ?? '' : '\uffff';
          const tableB = b.tableId ? tableById.get(b.tableId)?.name ?? '' : '\uffff';
          return tableA.localeCompare(tableB) ||
            (a.seatNumber ?? 999) - (b.seatNumber ?? 999) ||
            a.firstName.localeCompare(b.firstName);
        });
        return {
          invitationId,
          invitation: invById.get(invitationId),
          guests: sortedGuests,
          rsvp: rsvpByInv.get(invitationId),
        };
      })
      .sort((a, b) => {
        const newResponseOrder = Number(Boolean(b.rsvp?.isNew)) - Number(Boolean(a.rsvp?.isNew));
        if (newResponseOrder !== 0) return newResponseOrder;
        const updatedOrder = (b.rsvp?.updatedAt ?? 0) - (a.rsvp?.updatedAt ?? 0);
        if (updatedOrder !== 0) return updatedOrder;
        return (a.invitation?.familyName ?? '').localeCompare(b.invitation?.familyName ?? '');
      });
  }, [filtered, invById, rsvpByInv, tableById]);

  const tableGroups = useMemo(() => {
    const grouped = new Map<string, Guest[]>();
    for (const guest of filtered) {
      const groupKey = guest.tableId ?? 'unassigned';
      const group = grouped.get(groupKey) ?? [];
      group.push(guest);
      grouped.set(groupKey, group);
    }

    return [...grouped.entries()]
      .map(([tableId, groupGuests]) => ({
        tableId,
        table: tableId === 'unassigned' ? undefined : tableById.get(tableId),
        guests: [...groupGuests].sort((a, b) => {
          return (a.seatNumber ?? 999) - (b.seatNumber ?? 999) ||
            (invById.get(a.invitationId)?.familyName ?? '').localeCompare(invById.get(b.invitationId)?.familyName ?? '') ||
            a.firstName.localeCompare(b.firstName);
        }),
      }))
      .sort((a, b) => {
        const newResponseOrder = Number(b.guests.some((guest) => rsvpByInv.get(guest.invitationId)?.isNew)) - Number(a.guests.some((guest) => rsvpByInv.get(guest.invitationId)?.isNew));
        if (newResponseOrder !== 0) return newResponseOrder;
        if (!a.table && b.table) return 1;
        if (a.table && !b.table) return -1;
        return (a.table?.name ?? '').localeCompare(b.table?.name ?? '');
      });
  }, [filtered, invById, tableById, rsvpByInv]);

  const openCreate = () => {
    setEditing(null);
    reset({ invitationId: invitations[0]?.id ?? '', firstName: '', lastName: '', tableId: '', seatNumber: '', beverageId: '', isChild: false });
    setShowForm(true);
  };

  const openEdit = (g: Guest) => {
    setEditing(g);
    reset({
      invitationId: g.invitationId,
      firstName: g.firstName,
      lastName: g.lastName,
      tableId: g.tableId ?? '',
      seatNumber: g.seatNumber ?? '',
      beverageId: g.beverageId ?? '',
      isChild: g.isChild,
    });
    setShowForm(true);
  };

  const onSubmit = async (values: FormValues) => {
    const now = Date.now();
    const inv = invById.get(values.invitationId);
    if (!inv) { show('error', 'Veuillez sélectionner une invitation.'); return; }

    // enforce max people cap
    const siblings = guests.filter((x) => x.invitationId === values.invitationId && x.id !== editing?.id);
    if (siblings.length + 1 > inv.maxPeople) {
      show('error', `Cette invitation autorise ${inv.maxPeople} personnes maximum.`);
      return;
    }

    const seat = values.seatNumber === '' ? null : Number(values.seatNumber);
    const tableId = values.tableId || null;
    const beverageId = values.beverageId || null;

    if (editing) {
      updateGuest({
        ...editing,
        invitationId: values.invitationId,
        firstName: values.firstName,
        lastName: values.lastName,
        tableId,
        seatNumber: seat,
        beverageId,
        isChild: values.isChild,
        updatedAt: now,
      });
      show('success', 'Invité mis à jour.');
    } else {
      addGuest({
        id: uuid(),
        invitationId: values.invitationId,
        firstName: values.firstName,
        lastName: values.lastName,
        tableId,
        seatNumber: seat,
        beverageId,
        beverageQuantity: beverageId ? 1 : null,
        isChild: values.isChild,
        createdAt: now,
        updatedAt: now,
      });
      show('success', 'Invité ajouté.');
    }
    markRsvpReviewed(values.invitationId);
    setShowForm(false);
  };

  const onDelete = () => {
    if (!deleteId) return;
    deleteGuest(deleteId);
    show('success', 'Invité supprimé.');
  };

  const totalCap = settings?.maxGuests ?? 100;

  const renderGuestRows = (rows: Guest[], forceHighlight: boolean, includeInvitationInfo: boolean) => rows.map((guest) => {
    const invitation = invById.get(guest.invitationId);
    const table = guest.tableId ? tableById.get(guest.tableId) : undefined;
    const beverage = guest.beverageId ? bevById.get(guest.beverageId) : undefined;
    const isNewResponse = forceHighlight || Boolean(rsvpByInv.get(guest.invitationId)?.isNew);
    return (
      <tr key={guest.id} className={`transition-colors ${isNewResponse ? 'bg-red-50/40 hover:bg-red-50' : 'hover:bg-gold-50/30'}`}>
        <td className={`px-4 py-3 font-medium ${isNewResponse ? 'text-red-800' : 'text-ink-800'}`}>
          {guest.firstName} {guest.lastName}
          {guest.isChild && <span className="ml-1.5 inline-flex items-center gap-0.5 text-xs text-blue-500"><Baby size={12} /> enfant</span>}
        </td>
        {includeInvitationInfo ? (
          <>
            <td className="px-4 py-3 font-mono text-xs text-gold-600">{invitation?.invitationNumber ?? '—'}</td>
            <td className="px-4 py-3 text-ink-600">{invitation?.familyName ?? '—'}</td>
          </>
        ) : (
          <td className="px-4 py-3 text-ink-600">{table?.name ?? 'En attente'}</td>
        )}
        <td className="px-4 py-3 text-ink-600">{guest.seatNumber ?? 'En attente'}</td>
        <td className="px-4 py-3 text-ink-600">{beverage?.name ?? '—'}</td>
        <td className="px-4 py-3 text-right">
          <button onClick={() => openEdit(guest)} className="btn-icon"><Pencil size={16} /></button>
          <button onClick={() => setDeleteId(guest.id)} className="btn-icon hover:text-red-500"><Trash2 size={16} /></button>
        </td>
      </tr>
    );
  });

  return (
    <div className="space-y-6">
      <PageHeader
        title="Invités"
        subtitle={`${guests.length} enregistrés — capacité max ${totalCap}`}
        icon={<Users size={22} />}
        actions={
          <button onClick={openCreate} disabled={invitations.length === 0} className="btn-primary">
            <Plus size={18} /> Ajouter un invité
          </button>
        }
      />

      {invitations.length === 0 ? (
        <EmptyState
          icon={<Users size={48} />}
          title="Créez d'abord une invitation"
          description="Les invités doivent être rattachés à une invitation. Commencez par l'écran Invitations."
        />
      ) : (
        <>
          <div className="flex flex-col sm:flex-row gap-3">
            <div className="relative flex-1">
              <Search size={18} className="absolute left-3 top-1/2 -translate-y-1/2 text-ink-400" />
              <input className="input pl-10" placeholder="Rechercher un nom…" value={search} onChange={(e) => setSearch(e.target.value)} />
            </div>
            <select className="input sm:w-64" value={filterInv} onChange={(e) => setFilterInv(e.target.value)}>
              <option value="">Toutes les invitations</option>
              {invitations.map((i) => (
                <option key={i.id} value={i.id}>{i.invitationNumber} — {i.familyName}</option>
              ))}
            </select>
            <div className="flex items-center gap-1 rounded-lg border border-ink-200 bg-white p-1">
              <span className="px-2 text-xs text-ink-400">Afficher par</span>
              <button
                type="button"
                onClick={() => setViewMode('invitation')}
                className={`rounded-md px-3 py-2 text-xs font-medium transition-colors ${viewMode === 'invitation' ? 'bg-gold-100 text-gold-700' : 'text-ink-500 hover:bg-ink-50'}`}
              >
                Invitation
              </button>
              <button
                type="button"
                onClick={() => setViewMode('table')}
                className={`flex items-center gap-1.5 rounded-md px-3 py-2 text-xs font-medium transition-colors ${viewMode === 'table' ? 'bg-gold-100 text-gold-700' : 'text-ink-500 hover:bg-ink-50'}`}
              >
                <Table2 size={14} /> Table
              </button>
            </div>
          </div>

          {filtered.length === 0 ? (
            <EmptyState icon={<Users size={40} />} title="Aucun invité trouvé" description="Modifiez votre recherche ou ajoutez un nouvel invité." />
          ) : (
            viewMode === 'invitation' ? (
              <div className="space-y-4">
                {invitationGroups.map(({ invitationId, invitation, guests: groupGuests, rsvp }) => {
                  const isNewResponse = Boolean(rsvp?.isNew);
                  const hasUnassigned = groupGuests.some((guest) => !guest.tableId || guest.seatNumber == null);
                  return (
                    <section key={invitationId} className={`card overflow-hidden border ${isNewResponse ? 'border-red-200' : 'border-ink-100'}`}>
                      <div className={`flex flex-col gap-3 border-b px-4 py-4 sm:flex-row sm:items-center sm:justify-between ${isNewResponse ? 'bg-red-50' : 'bg-ink-50/70'}`}>
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono text-xs font-semibold text-gold-600">{invitation?.invitationNumber ?? 'Invitation'}</span>
                            {rsvp?.status === 'confirmed' && <span className="rounded-full bg-sage-100 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-sage-700">Présence confirmée</span>}
                          </div>
                          <h2 className={`mt-1 text-base font-semibold ${isNewResponse ? 'text-red-800' : 'text-ink-800'}`}>{invitation?.familyName ?? 'Famille non renseignée'}</h2>
                          <p className="mt-0.5 text-xs text-ink-500">{groupGuests.length} personne{groupGuests.length > 1 ? 's' : ''} — triée{groupGuests.length > 1 ? 's' : ''} par table et place</p>
                        </div>
                        <div className="flex flex-wrap items-center gap-2 text-[10px] font-semibold uppercase tracking-wide">
                          {isNewResponse && <span className="rounded-full bg-red-600 px-2.5 py-1 text-white">Nouvelle confirmation</span>}
                          {isNewResponse && hasUnassigned && <span className="rounded-full border border-red-200 bg-white px-2.5 py-1 text-red-700">Table et place en attente</span>}
                        </div>
                      </div>
                      <div className="overflow-x-auto scrollbar-thin">
                        <table className="w-full text-sm">
                          <thead className="text-left text-xs uppercase tracking-wider text-ink-500">
                            <tr>
                              <th className="px-4 py-3 font-medium">Nom</th>
                              <th className="px-4 py-3 font-medium">Table</th>
                              <th className="px-4 py-3 font-medium">Place</th>
                              <th className="px-4 py-3 font-medium">Boisson</th>
                              <th className="px-4 py-3 font-medium text-right">Actions</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-ink-100">
                            {renderGuestRows(groupGuests, isNewResponse, false)}
                          </tbody>
                        </table>
                      </div>
                    </section>
                  );
                })}
              </div>
            ) : (
              <div className="space-y-4">
                {tableGroups.map(({ tableId, table, guests: groupGuests }) => {
                  const hasNewResponse = groupGuests.some((guest) => rsvpByInv.get(guest.invitationId)?.isNew);
                  const isUnassigned = !table;
                  return (
                    <section key={tableId} className={`card overflow-hidden border ${hasNewResponse ? 'border-red-200' : isUnassigned ? 'border-gold-200' : 'border-ink-100'}`}>
                      <div className={`flex flex-col gap-2 border-b px-4 py-4 sm:flex-row sm:items-center sm:justify-between ${hasNewResponse ? 'bg-red-50' : isUnassigned ? 'bg-gold-50' : 'bg-ink-50/70'}`}>
                        <div>
                          <div className="flex items-center gap-2">
                            <Table2 size={18} className="text-gold-600" />
                            <h2 className="text-base font-semibold text-ink-800">{table?.name ?? 'Table et place en attente'}</h2>
                          </div>
                          <p className="mt-1 text-xs text-ink-500">{groupGuests.length} invité{groupGuests.length > 1 ? 's' : ''} — classé{groupGuests.length > 1 ? 's' : ''} par place</p>
                        </div>
                        <div className="flex flex-wrap gap-2 text-[10px] font-semibold uppercase tracking-wide">
                          {isUnassigned && <span className="rounded-full bg-gold-500 px-2.5 py-1 text-white">Affectation en attente</span>}
                          {hasNewResponse && <span className="rounded-full bg-red-600 px-2.5 py-1 text-white">Nouvelle confirmation</span>}
                        </div>
                      </div>
                      <div className="overflow-x-auto scrollbar-thin">
                        <table className="w-full text-sm">
                          <thead className="text-left text-xs uppercase tracking-wider text-ink-500">
                            <tr>
                              <th className="px-4 py-3 font-medium">Nom</th>
                              <th className="px-4 py-3 font-medium">Invitation</th>
                              <th className="px-4 py-3 font-medium">Famille</th>
                              <th className="px-4 py-3 font-medium">Place</th>
                              <th className="px-4 py-3 font-medium">Boisson</th>
                              <th className="px-4 py-3 font-medium text-right">Actions</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-ink-100">
                            {renderGuestRows(groupGuests, false, true)}
                          </tbody>
                        </table>
                      </div>
                    </section>
                  );
                })}
              </div>
            )
          )}
        </>
      )}

      <Modal
        open={showForm}
        onClose={() => setShowForm(false)}
        title={editing ? 'Modifier un invité' : 'Ajouter un invité'}
        footer={
          <>
            <button className="btn-secondary" onClick={() => setShowForm(false)}>Annuler</button>
            <button className="btn-primary" onClick={handleSubmit(onSubmit)}>Enregistrer</button>
          </>
        }
      >
        <div className="space-y-4">
          <div>
            <label className="label">Invitation</label>
            <select className={`input ${errors.invitationId ? 'input-error' : ''}`} {...register('invitationId', { required: 'Champ requis' })}>
              <option value="">Sélectionner…</option>
              {invitations.map((i) => (
                <option key={i.id} value={i.id}>{i.invitationNumber} — {i.familyName}</option>
              ))}
            </select>
            {errors.invitationId && <p className="error-text">{errors.invitationId.message}</p>}
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="label">Prénom</label>
              <input className={`input ${errors.firstName ? 'input-error' : ''}`} {...register('firstName', { required: 'Champ requis' })} />
              {errors.firstName && <p className="error-text">{errors.firstName.message}</p>}
            </div>
            <div>
              <label className="label">Nom</label>
              <input className={`input ${errors.lastName ? 'input-error' : ''}`} {...register('lastName', { required: 'Champ requis' })} />
              {errors.lastName && <p className="error-text">{errors.lastName.message}</p>}
            </div>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="label">Table</label>
              <select className="input" {...register('tableId')}>
                <option value="">Aucune</option>
                {tables.map((t) => (
                  <option key={t.id} value={t.id}>{t.name} ({t.capacity})</option>
                ))}
              </select>
            </div>
            <div>
              <label className="label">N° de place</label>
              <input type="number" min={1} className="input" placeholder="Ex : 3" {...register('seatNumber', { setValueAs: (v) => v === '' ? '' : Number(v) })} />
            </div>
          </div>
          <div>
            <label className="label">Boisson</label>
            <select className="input" {...register('beverageId')}>
              <option value="">Aucune</option>
              {beverages.map((b) => (
                <option key={b.id} value={b.id}>{b.name}</option>
              ))}
            </select>
          </div>
          <label className="flex items-center gap-2 text-sm text-ink-600 cursor-pointer">
            <input type="checkbox" className="h-4 w-4 rounded border-ink-300 text-gold-500 focus:ring-gold-300" {...register('isChild')} />
            Enfant
          </label>
        </div>
      </Modal>

      <ConfirmDialog
        open={!!deleteId}
        onClose={() => setDeleteId(null)}
        onConfirm={onDelete}
        title="Supprimer cet invité"
        message="Cette action est irréversible."
        confirmLabel="Supprimer"
      />
    </div>
  );
}
