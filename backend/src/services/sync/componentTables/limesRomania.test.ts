import { describe, expect, it } from 'vitest';
import { LIMES_ROMANIA_URL, parseLimesRomania } from './limesRomania.js';

/** Romania's table of Dacia's components, cut to a heading and three rows as the page gave them on 2026-12-16. */
const PAGE = `<table class="dataframe" border="1"><thead><tr><th>ID</th><th>Name of the component part</th></tr></thead>
<tbody>
<tr><td>&nbsp;</td><td style="color: #ff0000;">SECTOR 1</td><td>&nbsp;</td></tr>
<tr>
<td>1.2</td>
<td>V&#259;r&#259;dia - Arcidava / Pust&#259;</td>
<td>auxiliary fort</td><td>32.76</td><td>3.57</td><td>Vărădia</td><td>Caraș-Severin</td>
<td><a href="https://www.google.com/maps/search/?t=m&amp;api=1&amp;query=45.07919166666667,21.55191388888889" target="_blank">Google Map</a></td>
<td><a href="https://map.cimec.ro/Mapserver/?layer=ran&amp;cod=54519.01" target="_blank">RAN Map</a></td>
<td><a href="https://ran.cimec.ro/sel.asp?codran=54519.01" target="_blank">RAN</a></td>
</tr>
<tr><td>1.8</td><td>Mehadia &ndash; Praetorium / Zid&icirc;nă</td><td>auxiliary fort</td>
<td><a href="https://www.google.com/maps/search/?t=m&amp;api=1&amp;query=44.9046,22.3655">Google Map</a></td><td>&nbsp;</td><td>&nbsp;</td></tr>
<tr><td>1.9</td><td>Teregova - La Hideg</td><td><a href="https://www.google.com/maps/search/?query=144.1,22.3">Google Map</a></td></tr>
</tbody></table>`;

describe("Romania's table of Dacia's components", () => {
  it('reads each row with its name, point and RAN code, and no sector heading as a row', () => {
    expect(parseLimesRomania(PAGE)).toEqual([
      {
        id: '1.2', componentRef: null, name: 'Vărădia - Arcidava / Pustă', code: '54519.01',
        point: { latitude: 45.07919166666667, longitude: 21.55191388888889 },
        href: 'https://ran.cimec.ro/sel.asp?codran=54519.01',
      },
      {
        id: '1.8', componentRef: null, name: 'Mehadia – Praetorium / Zidînă', code: null,
        point: { latitude: 44.9046, longitude: 22.3655 }, href: LIMES_ROMANIA_URL,
      },
      // A latitude past the pole is no point on the globe.
      { id: '1.9', componentRef: null, name: 'Teregova - La Hideg', code: null, point: null, href: LIMES_ROMANIA_URL },
    ]);
  });

  it('keeps no markup in a name, not even one the page spells as character references', () => {
    const page = `<tbody><tr><td>1.3</td><td>Ilidia &lt;script&gt;alert(1)&lt;/script&gt; - <b>Cetate</b></td>
<td><a href="https://www.google.com/maps/search/?query=44.9,21.7">Google Map</a></td></tr></tbody>`;
    expect(parseLimesRomania(page).map(row => row.name)).toEqual(['Ilidia scriptalert(1)/script - Cetate']);
  });

  it('reads nothing from a page with no table', () => {
    expect(parseLimesRomania('<html><body>Maintenance</body></html>')).toEqual([]);
  });
});
