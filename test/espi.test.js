import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseXml, childText, descendants } from '../src/xml.js';
import {
  isConsumptionReadingType,
  parseGreenButtonFeed,
  usagePointPlatformId,
} from '../src/espi.js';
import { METER_ID, buildFeed, daysAgo, makeReadings } from './helpers.js';

test('the XML reader drops namespace prefixes and decodes entities and CDATA', () => {
  const root = parseXml(`<?xml version="1.0"?>
    <!DOCTYPE feed>
    <a:feed xmlns:a="urn:x" attr='1 &amp; 2'>
      <!-- a comment with <tags> -->
      <a:title>PG&amp;E &#233;lectricit&#xE9;</a:title>
      <b:note xmlns:b="urn:y"><![CDATA[<not a tag>]]></b:note>
      <empty href="x>y"/>
    </a:feed>`);
  assert.equal(root.name, 'feed');
  assert.equal(root.attributes.attr, '1 & 2');
  assert.equal(childText(root, 'title'), 'PG&E électricité');
  assert.equal(childText(root, 'note'), '<not a tag>');
  assert.equal(descendants(root, 'empty')[0].attributes.href, 'x>y');
});

test('the XML reader refuses a malformed document', () => {
  assert.throws(() => parseXml(''), /Empty/);
  assert.throws(() => parseXml('<feed><entry></feed>'), /Mismatched/);
  assert.throws(() => parseXml('<feed><entry>'), /Unclosed/);
  assert.throws(() => parseXml('just text'), /root element/);
});

test('a Green Button feed reads as its electricity meter only', () => {
  const start = daysAgo(3);
  const meters = parseGreenButtonFeed(buildFeed({ readings: makeReadings(start, 48) }));
  assert.equal(meters.length, 1, 'the gas usage point is skipped');
  const [meter] = meters;
  assert.equal(meter.id, METER_ID, 'the urn:uuid of the usage point, lowercase');
  assert.equal(meter.name, 'Home');
  assert.equal(meter.tzOffset, -28800);
  assert.equal(meter.currency, 'USD');
  assert.equal(meter.intervalLength, 3600, 'the hourly reading, not the 15-minute export');
  assert.equal(meter.readings.length, 48);
  assert.deepEqual(meter.readings[0], { start, duration: 3600, kwh: 1, cost: 0.25 });
});

test('the power-of-ten multiplier and the Wh unit are applied', () => {
  const xml = buildFeed({ readings: makeReadings(daysAgo(2), 2, 3600, 1234) }).replace(
    /<espi:powerOfTenMultiplier>0</,
    '<espi:powerOfTenMultiplier>-1<',
  );
  const [meter] = parseGreenButtonFeed(xml);
  assert.equal(meter.readings[0].kwh, 0.1234);
});

test('a feed whose meter has only a non-consumption reading yields a meter without readings', () => {
  const xml = buildFeed({ readings: makeReadings(daysAgo(2), 2), withExport: false }).replace(
    /<espi:uom>72</,
    '<espi:uom>38<', // W: a demand, not an energy
  );
  const [meter] = parseGreenButtonFeed(xml);
  assert.equal(meter.readings.length, 0);
});

test('a later interval block corrects the reading of the same instant', () => {
  const start = daysAgo(2);
  const readings = [...makeReadings(start, 24), ...makeReadings(start, 1, 3600, 3000)];
  const [meter] = parseGreenButtonFeed(buildFeed({ readings, withExport: false }));
  assert.equal(meter.readings.length, 24);
  assert.equal(meter.readings[0].kwh, 3);
});

test('a single entry without links still reads (Download My Data files)', () => {
  const xml = `<feed xmlns="http://www.w3.org/2005/Atom">
    <entry><id>urn:uuid:ABC-1</id><content><UsagePoint xmlns="http://naesb.org/espi"><ServiceCategory><kind>0</kind></ServiceCategory></UsagePoint></content></entry>
    <entry><content><MeterReading xmlns="http://naesb.org/espi"/></content></entry>
    <entry><content><IntervalBlock xmlns="http://naesb.org/espi"><IntervalReading><timePeriod><duration>900</duration><start>1764460800</start></timePeriod><value>250</value></IntervalReading></IntervalBlock></content></entry>
  </feed>`;
  const [meter] = parseGreenButtonFeed(xml);
  assert.equal(meter.id, 'abc-1');
  assert.equal(meter.name, 'Green Button meter abc-1');
  assert.deepEqual(meter.readings, [{ start: 1764460800, duration: 900, kwh: 0.25, cost: null }]);
});

test('a document that is not a feed is refused', () => {
  assert.throws(() => parseGreenButtonFeed('<html><body/></html>'), /Not a Green Button feed/);
});

test('usage point ids are stable and safe', () => {
  assert.equal(usagePointPlatformId('urn:uuid:AB-CD', undefined), 'ab-cd');
  assert.equal(
    usagePointPlatformId(undefined, 'https://x/Subscription/5/UsagePoint/7'),
    'usagepoint-7',
  );
  assert.throws(() => usagePointPlatformId('', ''), /identifier/);
});

test('only the delivered energy in Wh is a consumption', () => {
  assert.equal(isConsumptionReadingType(undefined), true);
  assert.equal(isConsumptionReadingType({ uom: 72, flowDirection: 1 }), true);
  assert.equal(isConsumptionReadingType({ uom: 72, flowDirection: 19 }), false);
  assert.equal(isConsumptionReadingType({ uom: 169 }), false);
  assert.equal(isConsumptionReadingType({ uom: 72, accumulationBehaviour: 1 }), false);
});
