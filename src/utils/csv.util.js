const fs = require('fs');
const { parse } = require('@fast-csv/parse');

function streamCsv(filePath, onRow, onEnd, onError) {
  let rowNumber = 0;
  const stream = fs
    .createReadStream(filePath)
    .pipe(parse({ headers: true, ignoreEmpty: false, trim: false }))
    .on('error', (err) => onError(err))
    .on('data', (row) => {
      rowNumber += 1;
      onRow(row, rowNumber);
    })
    .on('end', (count) => onEnd(count, rowNumber));
  return stream;
}

module.exports = { streamCsv };
