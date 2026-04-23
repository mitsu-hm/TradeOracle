from ml_engine import StockPredictor
try:
    predictor = StockPredictor()
    result = predictor.train_and_predict("AAPL")
    print("Success")
except Exception as e:
    import traceback
    traceback.print_exc()
