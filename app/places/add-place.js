import { displayCategory } from '../core.js';
import { dataLayer } from '../store.js';
import { CATEGORY_MAX, CountryInput, DoneFields, NOTE_MAX, SelectOrNew, categorySlugs } from '../form-fields.js';
import { getShowField } from '../prefs.js';
import { enterPickCoordsMode } from '../map/index.js';
import { closeModal } from '../modal.js';
import { t } from '../i18n.js';
import { ErrorBox, Field, html, useState } from '../view.js';
import { PaneFoot } from '../add/pane-foot.js';
import { parseCoords, placePayload, placeSnapshot, placeValues } from './place-payload.js';

/** @param {Event} e */
const valueOf = e => /** @type {HTMLInputElement} */ (e.currentTarget).value;

// The Place form of the Add dialog. `prefillCoords` is a map pick, `draft`
// the fields to restore around one, `reopen` opens the dialog again with the
// picked position, and `onCatalog` shows the catalogue instead.
/**
 * @param {{ prefillCoords?: { lat: number, lng: number } | null, draft?: any,
 *   reopen: (coords: { lat: number, lng: number }, draft: any) => void,
 *   onCatalog: (() => void) | null }} props
 */
export function AddPlace({ prefillCoords, draft, reopen, onCatalog }) {
  const c = prefillCoords;
  const [v, setV] = useState(() => placeValues(draft, categorySlugs()));
  const [coords, setCoords] = useState(c ? c.lat.toFixed(5) + ', ' + c.lng.toFixed(5) : '');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  /** @param {Partial<typeof v>} p */
  const patch = p => setV((/** @type {any} */ prev) => ({ ...prev, ...p }));
  /** @param {keyof typeof v} k */
  const text = k => (/** @type {Event} */ e) => patch({ [k]: valueOf(e) });

  // The dialog closes for the map click and reopens with the typed values,
  // so a pick keeps what the user entered.
  const pick = () => {
    const snapshot = placeSnapshot(v);
    closeModal();
    enterPickCoordsMode((/** @type {{ lat: number, lng: number }} */ latlng) => {
      reopen({ lat: latlng.lat, lng: latlng.lng }, snapshot);
    });
  };
  const submit = (/** @type {Event} */ e) => {
    e.preventDefault();
    const r = placePayload({ ...v, ...parseCoords(coords) }, getShowField);
    if ('error' in r) { setError(t('place.pickLocation')); return; }
    setBusy(true);
    dataLayer.createPlace(r.payload)
      .then(() => { closeModal(); })
      .catch((/** @type {Error} */ err) => { setBusy(false); setError(err.message); });
  };

  return html`<form id="place-form" onSubmit=${submit}>
    <div class="ui-dialog-body">
      <div class="ui-section">
        <${Field} id="p-name" label=${t('form.name')} required>
          <input type="text" id="p-name" required maxlength="200" value=${v.name} onInput=${text('name')} />
        <//>
        <${Field} id="p-coords" label=${t('form.location')} required>
          <div class="ui-control-row">
            <input type="text" id="p-coords" required maxlength="60" autocomplete="off" placeholder=${t('place.coordsPlaceholder')}
              value=${coords} onInput=${(/** @type {Event} */ e) => setCoords(valueOf(e))} />
            <button type="button" class="ui-button" id="pick-on-map" onClick=${pick}>${t('form.pickOnMap')}</button>
          </div>
        <//>
        <div class="form-pair">
          <${Field} id="p-category" label=${t('form.category')}>
            <${SelectOrNew} id="p-category" options=${categorySlugs()} labelOf=${displayCategory} value=${v.category}
              onChange=${(/** @type {any} */ category) => patch({ category })} newPlaceholder=${t('form.newCategory')} maxLength=${CATEGORY_MAX} />
          <//>
          <${Field} id="p-country" label=${t('form.country')}>
            <${CountryInput} id="p-country" value=${v.country} onInput=${(/** @type {string} */ country) => patch({ country })} />
          <//>
        </div>
        ${(getShowField('local-name') || getShowField('tags')) && html`<div class="form-pair">
          ${getShowField('local-name') && html`<${Field} id="p-local-name" label=${t('form.localName')}>
            <input type="text" id="p-local-name" maxlength="200" placeholder=${t('form.localNamePlaceholder')} value=${v.local_name} onInput=${text('local_name')} />
          <//>`}
          ${getShowField('tags') && html`<${Field} id="p-tags" label=${t('form.tags')}>
            <input type="text" id="p-tags" placeholder=${t('place.tagsPlaceholder')} value=${v.tags} onInput=${text('tags')} />
          <//>`}
        </div>`}
        ${getShowField('note') && html`<${Field} id="p-note" label=${t('form.note')}>
          <textarea rows="2" id="p-note" maxlength=${NOTE_MAX} value=${v.note} onInput=${text('note')}></textarea>
        <//>`}
        <div class="form-pair">
          ${getShowField('image') && html`<${Field} id="p-image" label=${t('form.imageUrl')}>
            <input type="url" id="p-image" maxlength="1000" placeholder=${t('form.imagePlaceholder')} value=${v.image} onInput=${text('image')} />
          <//>`}
          <${Field} id="p-sources" label=${t('form.sources')}>
            <textarea rows="1" id="p-sources" placeholder=${t('form.sourcesPlaceholder')} value=${v.sources} onInput=${text('sources')}></textarea>
          <//>
        </div>
        <${DoneFields} ids=${{ toggle: 'p-visited', extras: 'p-visited-extras', date: 'p-date-visited', rating: 'p-rating' }}
          label=${t('place.visited')} dateLabel=${t('place.dateVisited')} on=${v.visited}
          onToggle=${(/** @type {boolean} */ visited) => patch({ visited })}
          date=${v.date_visited} onDate=${(/** @type {string} */ date_visited) => patch({ date_visited })}
          rating=${v.rating} onRating=${(/** @type {number} */ rating) => patch({ rating })} />
      </div>
      <${ErrorBox} id="add-error" msg=${error} />
    </div>
    <${PaneFoot} to="catalog" onSwitch=${onCatalog}>
      <button type="submit" class="ui-button ui-button-primary" id="place-submit" disabled=${busy}>${t('place.add')}</button>
    <//>
  </form>`;
}
