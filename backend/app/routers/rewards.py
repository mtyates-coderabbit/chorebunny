"""CRUD endpoints for the reward catalog."""

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from app import crud, product_import, schemas
from app.database import get_db
from app.parent_lock import ParentOnly

router = APIRouter(prefix="/rewards", tags=["rewards"])


@router.get("", response_model=list[schemas.Reward])
def list_rewards(active_only: bool = False, db: Session = Depends(get_db)) -> list[schemas.Reward]:
    """Return rewards cheapest first; admin sees all, the child view passes active_only=true."""
    return crud.get_rewards(db, active_only=active_only)


@router.post("/import", response_model=schemas.RewardImportResult, dependencies=[ParentOnly])
def import_reward(data: schemas.RewardImportRequest, db: Session = Depends(get_db)) -> schemas.RewardImportResult:
    """Fetch a product page and extract a suggested name, image, and carrot cost; raise HTTPException(422) if it can't be fetched or parsed."""
    try:
        product = product_import.fetch_product_info(str(data.url))
    except product_import.ProductImportError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    rate = crud.get_settings(db).carrots_per_dollar
    return schemas.RewardImportResult(
        name=product.name,
        price=product.price,
        image_url=product.image_url,
        suggested_carrot_cost=round(product.price * rate),
    )


@router.post("", response_model=schemas.Reward, status_code=201, dependencies=[ParentOnly])
def create_reward(data: schemas.RewardCreate, db: Session = Depends(get_db)) -> schemas.Reward:
    """Create a reward."""
    return crud.create_reward(db, data)


@router.put("/{reward_id}", response_model=schemas.Reward, dependencies=[ParentOnly])
def update_reward(reward_id: int, data: schemas.RewardUpdate, db: Session = Depends(get_db)) -> schemas.Reward:
    """Update supplied reward fields, including deactivation; raise HTTPException(404) if missing."""
    reward = crud.update_reward(db, reward_id, data)
    if not reward:
        raise HTTPException(status_code=404, detail="Reward not found")
    return reward


@router.delete("/{reward_id}", status_code=204, dependencies=[ParentOnly])
def delete_reward(reward_id: int, db: Session = Depends(get_db)) -> None:
    """Delete a reward while preserving redemption history; raise HTTPException(404) if missing."""
    if not crud.delete_reward(db, reward_id):
        raise HTTPException(status_code=404, detail="Reward not found")
