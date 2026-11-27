# Flight Atlas

Flight Atlas is a side project that turns a flight log into an animated map. Play through the sample itinerary, jump to an individual route, or search the logbook by destination, date, or travel reason.

[Open the viewer](https://curtislam485.github.io/flight-atlas/)

## Import your own flights

Select **Import data** and choose a CSV or XLSX file. Provide **From**, **To**, and **Date** columns with three-letter IATA codes and dates in YYYY-MM-DD format. **Arrival** and **Reason** are optional. The viewer previews changes before saving them in your browser.

```csv
From,To,Date,Reason
SEA,DEN,2025-06-07,Weekend getaway
```

## Run locally

From the repository root, serve the files and open [localhost:8000](http://localhost:8000).

```sh
python -m http.server 8000
```

The public `seed.js` contains a fictional itinerary and a public airport directory. GitHub Pages serves the viewer from the portfolio’s `flight-atlas` submodule.

Changes pushed to `main` advance the portfolio’s submodule and trigger a GitHub Pages build. You can also update the submodule manually from the [Actions tab](https://github.com/curtislam485/flight-atlas-demo/actions/workflows/update-portfolio.yml).
