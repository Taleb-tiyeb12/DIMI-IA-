"""API locale appelée par l'extension.  Lancement : uvicorn api:app --reload"""
from typing import Optional
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field
from ecoengine.config import TASKS, LENGTHS
from ecoengine.recommend import recommend, load_table

app = FastAPI(title="MindShift eco-engine")
app.add_middleware(CORSMiddleware, allow_origin_regex=r"chrome-extension://.*",
                   allow_methods=["GET", "POST"], allow_headers=["*"])


class Request(BaseModel):
    prompt: str = Field(min_length=1)
    current_model: Optional[str] = None
    tolerance: float = Field(0.95, gt=0, le=1)
    task: Optional[str] = None
    length: Optional[str] = None


@app.get("/health")
def health():
    return {"status": "ok"}


@app.get("/models")
def models():
    """Pour les listes déroulantes de l'extension."""
    try:
        table = load_table()
    except FileNotFoundError as e:
        raise HTTPException(503, str(e))
    return {"models": sorted(table["model"].unique().tolist()),
            "tasks": list(TASKS), "lengths": LENGTHS}


@app.post("/recommend")
def post_recommend(req: Request):
    try:
        return recommend(req.prompt, req.current_model, req.tolerance, req.task, req.length)
    except FileNotFoundError as e:
        raise HTTPException(503, str(e))
    except ValueError as e:
        raise HTTPException(422, str(e))
