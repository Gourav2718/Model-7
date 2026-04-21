# Bitcoin Forecast Dashboard

This project now includes:
- Backend API using FastAPI
- Frontend dashboard with Plotly graph
- Future prediction by date range using your saved `prophet_model.pkl`

## Run

```bash
pip install -r requirements.txt
uvicorn app.main:app --reload
```

Open: `http://127.0.0.1:8000`

## Features

- Historical Bitcoin close-price visualization
- Future prediction in a custom date range
- Forecast confidence band (upper/lower)
- Model comparison dashboard with MAE, RMSE, MAPE, and R2
- Clean responsive UI for desktop and mobile

## API Endpoints

- `GET /api/metadata`
- `GET /api/history`
- `GET /api/predict?start_date=YYYY-MM-DD&end_date=YYYY-MM-DD`
- `GET /api/model-comparison`
