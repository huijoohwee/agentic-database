const pick = (sorted, fraction) => {
  const at = (sorted.length - 1) * fraction, low = Math.floor(at);
  return sorted[low] + (at - low) * ((sorted[low + 1] ?? sorted[low]) - sorted[low]);
};
const spread = (values, less) => {
  if (values.length <= less) return null;
  const mean = values.reduce((sum, value) => sum + value, 0) / values.length;
  return Math.sqrt(values.reduce((sum, value) => sum + (value - mean) ** 2, 0) / (values.length - less));
};
const ascending = values => Float64Array.from(values).sort();

/** Adds the statistics SQLite lacks. Empty values are ignored, as in its own aggregates. */
export function addStatistics(db) {
  // SQLite drops an error thrown while stepping, so a wrong input is kept and raised with the result.
  const aggregate = (name, width, finish) => {
    const add = (state, args) => {
      if (args.some(value => value === null)) return state;
      if (args.some(value => typeof value !== 'number')) state.invalid = true;
      else state.rows.push(width === 1 ? args[0] : args);
      return state;
    };
    db.aggregate(name, {
      start: () => ({ rows: [], invalid: false }),
      step: width === 1 ? (state, value) => add(state, [value]) : (state, left, right) => add(state, [left, right]),
      result: ({ rows, invalid }) => {
        if (invalid) throw new Error(`${name} needs numbers`);
        return rows.length ? finish(rows) : null;
      },
    });
  };
  aggregate('median', 1, rows => pick(ascending(rows), 0.5));
  aggregate('stddev_samp', 1, rows => spread(rows, 1));
  aggregate('stddev', 1, rows => spread(rows, 1));
  aggregate('stddev_pop', 1, rows => spread(rows, 0));
  aggregate('percentile_cont', 2, rows => {
    const fraction = rows[0][1];
    if (!(fraction >= 0 && fraction <= 1) || rows.some(row => row[1] !== fraction)) throw new Error('percentile_cont needs one fraction from 0 to 1');
    return pick(ascending(rows.map(row => row[0])), fraction);
  });
  aggregate('corr', 2, rows => {
    const mean = side => rows.reduce((sum, row) => sum + row[side], 0) / rows.length, x = mean(0), y = mean(1);
    let xy = 0, xx = 0, yy = 0;
    for (const [left, right] of rows) { xy += (left - x) * (right - y); xx += (left - x) ** 2; yy += (right - y) ** 2; }
    return xx && yy ? xy / Math.sqrt(xx * yy) : null;
  });
}

const round = value => typeof value === 'number' ? Number(value.toPrecision(12)) : value;

/** Measures each chosen column. Counts are exact: every row is read. */
export function profileTable(db, table, chosen) {
  const { name: from, rowCount } = table, get = sql => db.prepare(sql).get();
  return table.fields.filter(field => !chosen || chosen.includes(field.name)).map(({ name, type }) => {
    const { filled, distinct } = get(`SELECT count("${name}") filled, count(DISTINCT "${name}") "distinct" FROM "${from}"`);
    const out = { name, type, empty: rowCount - filled, emptyPct: rowCount ? Number(((rowCount - filled) / rowCount * 100).toFixed(2)) : 0, distinct,
      unique: filled > 0 && distinct === filled };
    if (!filled) return out;
    if (type === 'integer' || type === 'number') {
      // One read serves every measure; asking SQLite for each one would read the column again.
      const column = db.prepare(`SELECT "${name}" FROM "${from}" WHERE "${name}" IS NOT NULL`);
      column.setReturnArrays(true);
      const values = ascending(column.all().flat()), at = fraction => round(pick(values, fraction));
      Object.assign(out, { min: values[0], p1: at(0.01), p5: at(0.05), p25: at(0.25), median: at(0.5), p75: at(0.75), p95: at(0.95), p99: at(0.99),
        max: values.at(-1), mean: round(values.reduce((sum, value) => sum + value, 0) / filled), stddev: round(spread(values, 1)),
        zeros: values.filter(value => value === 0).length, negatives: values.filter(value => value < 0).length });
    } else if (type === 'date') Object.assign(out, get(`SELECT min("${name}") min, max("${name}") max,
      count(*) FILTER (WHERE "${name}" > date('now', 'localtime')) future FROM "${from}"`));
    else if (type === 'string') Object.assign(out, get(`SELECT min(length("${name}")) minLength, max(length("${name}")) maxLength,
      round(avg(length("${name}")), 1) avgLength, sum("${name}" <> trim("${name}")) padded FROM "${from}"`),
    // Values that differ only in letter case often mean one thing spelled two ways.
    { caseVariants: distinct - get(`SELECT count(DISTINCT lower("${name}")) n FROM "${from}"`).n });
    const common = (order, limit) => db.prepare(`SELECT "${name}" value, count(*) count FROM "${from}" WHERE "${name}" IS NOT NULL
      GROUP BY 1 ORDER BY 2 ${order}, 1 LIMIT ${limit}`).all()
      .map(({ value, count }) => ({ value: typeof value === 'string' && value.length > 80 ? value.slice(0, 80) + '…' : value, count }));
    if (!out.unique) out.top = common('DESC', 5);
    // Among categories, a value used once or twice is often a misspelling. Among names, codes and checked links it says nothing.
    const category = type === 'string' && distinct <= 1000 && distinct * 2 <= filled && !table.foreignKeys.some(key => key.fields.includes(name));
    if (category && distinct > 5) out.rare = common('ASC', Math.min(5, distinct - 5));
    return out;
  });
}
