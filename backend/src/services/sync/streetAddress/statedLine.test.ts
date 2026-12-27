import { describe, expect, it } from 'vitest';
import { foldName, statedLine, type AddressedPlace } from './statedLine.js';

const place = (towns: string[] = [], names: string[] = [], postcodes: string[] = [], streets: string[] = []): AddressedPlace =>
  ({ towns: new Set(towns.map(foldName)), names: new Set(names.map(foldName)), postcodes: new Set(postcodes), streetNames: new Set(streets.map(foldName)) });
const lineOf = (value: string, at: AddressedPlace = place(), language = 'en') => statedLine(value, language, at);

describe('the line a person says of a stated address (ADR-0312 decision 1)', () => {
  it.each([
    ["Villa Verdi, Via Giuseppe Verdi 31, 29010 Villanova Sull'Arda", 'Via Giuseppe Verdi 31'],
    ['1201 East Clay Street, Richmond, VA 23219', '1201 East Clay Street'],
    ['84, rue Claude-Monet', '84, rue Claude-Monet'],
    ['via Pasquale Stanislao Mancini, 20', 'via Pasquale Stanislao Mancini, 20'],
    ['ул. Александровская, д. 100, г. Таганрог, Ростовская обл., Россия', 'ул. Александровская, д. 100'],
    ['624600, Свердловская обл, Алапаевск г, ул. Ленина, д. 30', 'ул. Ленина, д. 30'],
    ['Queen Street, Jedburgh TD8 6EN', 'Queen Street'],
    ['Resslova 9a, Praha 2', 'Resslova 9a'],
    ['Water House, Lloyd Park, London E17 4PP', 'Water House, Lloyd Park'],
  ])('says %s as %s', (value, line) => {
    expect(lineOf(value, place(['Richmond', 'Praha 2', 'London', "Villanova sull'Arda", 'Таганрог'], ['Villa Verdi']))).toEqual({ line });
  });

  it.each([
    ['1, rue Vauquelin 14000', '1, rue Vauquelin'],
    ['5 rue Jean-Jacques Rousseau 95160 Montmorency', '5 rue Jean-Jacques Rousseau'],
    ['17, rue du Marché-aux-Herbes L-1728 Luxembourg', '17, rue du Marché-aux-Herbes'],
    ['20 bis et 22, rue Abel-Guy', '20 bis et 22, rue Abel-Guy'],
    ['88 90 rue Haute', '88 90 rue Haute'],
    ['945, 12e Avenue, Saint-Lin-Laurentides (Québec), J5M 2W4', '945, 12e Avenue'],
    ['1600 Pennsylvania Avenue NW, Washington, DC 20500', '1600 Pennsylvania Avenue NW'],
    ['1411 W Street, SE', '1411 W Street, SE'],
    ['30 Mouat St Fremantle', '30 Mouat St'],
    ['Slottsallén, SE-170 79', 'Slottsallén'],
    ['1062 Budapest, Andrássy út 87-89.', 'Andrássy út 87-89'],
    ['Osoite: Melalammentie 2, 40900 Jyväskylä', 'Melalammentie 2'],
    ['Şamaxı şəhəri, Şirvani küçəsi', 'Şirvani küçəsi'],
    ['гр. Банско пл. „Никола Вапцаров” № 3', 'пл. „Никола Вапцаров” № 3'],
    ['улица Остоженка, 37/7, строение 1', 'улица Остоженка, 37/7, строение 1'],
    ['вулиця Саксаганського, 95-б, Київ, Україна', 'вулиця Саксаганського, 95-б'],
    ['Մեսրոպ Մաշտոց պող. 17', 'Մեսրոպ Մաշտոց պող. 17'],
    ['San Polo, 2794 - 30125 Venezia (VE)', 'San Polo, 2794'],
    ['161, Sajik-ro, Jongno-gu, Seoul', '161, Sajik-ro'],
    ['Londres 247', 'Londres 247'],
  ])('keeps the number where it stands, and drops what is not the street: %s', (value, line) => {
    expect(lineOf(value, place(['Fremantle', 'Budapest', 'Washington, D.C.', 'NW']))).toEqual({ line });
  });

  it.each([
    'Rua das Janelas Verdes 1249 - 017', 'Rua das Janelas Verdes 1249-017 Lisboa', 'Rua das Janelas Verdes, 1249 – 017, Lisboa', '1249 - 017 Lisboa, Rua das Janelas Verdes',
  ])('takes no Portuguese postcode for a house number, however its hyphen is typed: %s', (value) => {
    expect(lineOf(value, place(['Lisboa']), 'pt')).toEqual({ line: 'Rua das Janelas Verdes' });
  });

  it('keeps a number that only looks like half of one', () => {
    expect(lineOf('San Polo, 2794 - 30125 Venezia (VE)')).toEqual({ line: 'San Polo, 2794' });
    expect(lineOf('Rua Augusta 12 - 14, 1100-053 Lisboa', place(['Lisboa']), 'pt')).toEqual({ line: 'Rua Augusta 12, 14' });
  });

  it("drops the place's own name before its street, and only where a street's word follows it", () => {
    const czartoryski = place(['Kraków'], ['Czartoryski Museum', 'Museo Czartoryski']);
    expect(lineOf('Museo Czartoryski ul. Św. Jana 19, 31-017', czartoryski, 'pl')).toEqual({ line: 'ul. Św. Jana 19' });
    expect(lineOf('Museo Czartoryski ul.Pijarska 15', czartoryski, 'pl')).toEqual({ line: 'ul.Pijarska 15' });
    // The street is called by the place's name, or by more than it.
    expect(lineOf('Hampton Court Road 5', place([], ['Hampton Court']))).toEqual({ line: 'Hampton Court Road 5' });
    expect(lineOf('Londres 247', place([], ['Londres']))).toEqual({ line: 'Londres 247' });
    // Another's name before the street is not the place's own.
    expect(lineOf('Muzeum Narodowe ul. Pijarska 15', czartoryski, 'pl')).toEqual({ line: 'Muzeum Narodowe ul. Pijarska 15' });
  });

  it('cuts the province, the city and the district off an address written with no spaces', () => {
    expect(lineOf('東京都台東区池之端1-4-24')).toEqual({ line: '池之端1-4-24' });
    expect(lineOf('〒921-8023　石川県金沢市千日町3-22')).toEqual({ line: '千日町3-22' });
    expect(lineOf('中国青海省西宁市为民巷41号')).toEqual({ line: '为民巷41号' });
    expect(lineOf('서울특별시 종로구 사직로 161')).toEqual({ line: '사직로 161' });
    expect(lineOf('東京都台東区')).toEqual({ refused: 'no-street' });
  });

  it('keeps a number that stands first, and drops a country and a storey after the street', () => {
    expect(lineOf('12 皇后大道中')).toEqual({ line: '12 皇后大道中' });
    expect(lineOf('東京都台東区池之端1-4-24, 日本')).toEqual({ line: '池之端1-4-24' });
    expect(lineOf('〒921-8023　石川県金沢市千日町3-22　日本')).toEqual({ line: '千日町3-22' });
    expect(lineOf('810000 中国青海省西宁市为民巷41号，3楼')).toEqual({ line: '为民巷41号' });
    expect(lineOf('104 台北市中山北路181號')).toEqual({ line: '中山北路181號' });
  });

  it('cuts a county, a prefecture and a district too, and the words after the number', () => {
    expect(lineOf('奈良県高市郡高取町壺阪3')).toEqual({ line: '壺阪3' });
    expect(lineOf('宜蘭縣宜蘭市新民里中山路3段106號')).toEqual({ line: '中山路3段106號' });
    expect(lineOf('屏東縣車城鄉福安村福安路51號')).toEqual({ line: '福安路51號' });
    expect(lineOf('中国新疆维吾尔自治区伊犁哈萨克自治州伊宁市解放南路45号')).toEqual({ line: '解放南路45号' });
    expect(lineOf('〒545-8545　大阪市阿倍野区阿倍野筋１丁目１－４３')).toEqual({ line: '阿倍野筋1丁目1-43' });
    expect(lineOf('福井県吉田郡永平寺町志比5-15 大本山永平寺')).toEqual({ line: '志比5-15' });
    expect(lineOf('香港新界荃灣楊屋道8號', place(['荃灣區']))).toEqual({ line: '楊屋道8號' });
    // A street called by the town's name keeps it.
    expect(lineOf('南京路8号', place(['南京']))).toEqual({ line: '南京路8号' });
  });

  it('finds the street of a Thai address by its word', () => {
    expect(lineOf('พระบรมมหาราชวัง ถนนหน้าพระลาน กรุงเทพมหานคร 10200')).toEqual({ line: 'ถนนหน้าพระลาน' });
    expect(lineOf('วัดโพธิ์ 2 ถนนสนามไชย แขวงพระบรมมหาราชวัง')).toEqual({ line: '2 ถนนสนามไชย' });
  });

  it.each([
    ['100 North Jefferson Street Lexington VA 24450', '100 North Jefferson Street'],
    ['39 Walbrook London', '39 Walbrook'],
    ['Keizerstraat 82 Paramaribo', 'Keizerstraat 82'],
    ['29 rue Descartes', '29 rue Descartes'],
    ['Malostranské náměstí110 00 Praha, Malá Strana', 'Malostranské náměstí'],
    ['Jakubské nám. 101/2, 602 00 Brno', 'Jakubské nám. 101/2'],
    ['Stiftsplatz 1 u. a.', 'Stiftsplatz 1'],
    ['Str. Radu Vodă 24A sector 4, municipiul București', 'Str. Radu Vodă 24A'],
    ['Nydegghof 2 / Nydeggasse 6', 'Nydegghof 2'],
    ['Nähe Schyrenplatz,Pfarrgereut,Schyrenplatz 1', 'Schyrenplatz 1'],
    ['Bei der St. Nikolaikirche 4', 'Bei der St. Nikolaikirche 4'],
    ['Triq tad-Dahra', 'Triq tad-Dahra'],
    ['Krakowskie Przedmieście', 'Krakowskie Przedmieście'],
  ])('says the street and its door alone: %s', (value, line) => {
    expect(lineOf(value, place(['Lexington', 'London', 'Paramaribo', 'Descartes', 'Praha', 'Brno'], [], [], ['Krakowskie Przedmieście']), 'de')).toEqual({ line });
  });

  it('takes the number behind a village for the street before it only where the place lies in that village', () => {
    expect(lineOf('Obere Hauptstraße, Rohrau 25', place(['Rohrau']), 'de')).toEqual({ line: 'Obere Hauptstraße 25' });
    expect(lineOf('Hauptstraße, Kierling 187', place(['Klosterneuburg']), 'de')).toEqual({ refused: 'number-unsure' });
  });

  it.each([
    ['Isola Caprera, La Maddalena', 'no-street'],
    ['Isola Caprera 6, 07024 la Maddalena', 'town-and-number'],
    ['3400 Hillerød', 'no-street'],
    ['Sestiere San Marco, Venezia', 'no-street'],
    ['Buckingham Palace, London SW1A 1AA', 'own-name'],
    ['Hampton Court Palace, East Molesey KT8 9AU', 'own-name'],
    ['Żelazowa Wola 15, 96-503 Sochaczew', 'town-and-number'],
    ['near Sawrey, Ambleside LA22 0LF', 'no-street'],
    ['Între str. Covaci și str. Franceză; carou cadastral 13 - 14; CB, municipiul București', 'no-street'],
    ['Ant. Carr. México-Pachuca s/n, Km. 23.5, Col. San Juan Alcahuacan, 55000', 'no-street'],
    ['11 bis', 'no-street'],
    ['dans ton cul', 'no-street'],
    ['พระบรมมหาราชวัง กรุงเทพมหานคร 10200', 'no-street'],
    ['RT.5/RW.2, Gambir, Kota Jakarta Pusat', 'no-street'],
    ['Sangkat Chey Chumneas 3', 'no-street'],
    ['Scavi archeologici di Pompei - Regio VII - Insula 7 - 32', 'no-street'],
    ['6373 Ennetbürgen / Bürgenberg 1', 'no-street'],
  ])('says no address rather than a wrong one: %s', (value, refused) => {
    const at = place(['Caprera', 'La Maddalena', 'Hillerød', 'Venezia', 'Żelazowa Wola'], ['Hampton Court Palace', 'Buckingham Palace']);
    expect(lineOf(value, at)).toEqual({ refused });
  });

  it('reads a value written to be slow at the cost of its length', () => {
    const started = performance.now();
    for (const unit of ['1', '1 ', '1-1', '1 bis ', 'a ', '( ', ' - ']) lineOf(`${unit.repeat(150 / unit.length)}!`);
    lineOf('1東'.repeat(20000));
    expect(performance.now() - started).toBeLessThan(1000);
  });

  it('refuses a value that lists the doors of a whole park', () => {
    expect(lineOf(`${'Schloßstraße 4, 9 (Neues Schloss); '.repeat(5)}Buchenweg 1`)).toEqual({ refused: 'several-addresses' });
  });
});
