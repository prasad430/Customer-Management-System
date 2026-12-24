"""Routes of the website content (CMS) API; included in main.py.

Visitors read published content only; everything else needs an administrator. Nothing here may be
kept by a browser or proxy, so that a published change shows at the next refresh.

  GET    /api/content                    visitors: published, visible blocks. Administrators: all
  GET    /api/content/section/{name}     the same for one section
  GET    /api/content/{id}               the same for one block
  GET    /api/content/lookup?path=       the published listing whose page is at that address
  GET    /api/content/preview            a page with its unpublished changes   (administrator)
  POST   /api/content                    create a draft block                  (administrator)
  PUT    /api/content/{id}               change the working copy               (administrator)
  DELETE /api/content/{id}[?delete_images=true]                                (administrator)
  PUT    /api/content/{id}/visibility    hide or show                          (administrator)
  PUT    /api/content/order              reorder the blocks of a page          (administrator)
  POST   /api/content/{id}/publish, /api/content/{id}/unpublish                (administrator)
  POST   /api/content/publish            publish every change of a page        (administrator)
  GET, POST /api/images; PUT, DELETE /api/images/{id}   the picture library    (administrator)
"""
from typing import Callable, Optional

from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, Response, UploadFile, status

import auth
import config
import content_service
from content_models import (
    SECTION_NAMES,
    ContentCreate,
    ContentOrder,
    ContentOut,
    ContentUpdate,
    ContentVisibility,
    ImageOut,
    PagePublish,
)
from models import _MENU_ID_PATTERN as _ID_PATTERN

_SECTIONS = "^(" + "|".join(SECTION_NAMES) + ")$"


def _valid(value: str, missing: Exception) -> str:
    """The id from the address, or ``missing`` (a 404) when it could never be one."""
    if not _ID_PATTERN.fullmatch(value):
        raise missing
    return value


def _content(content_id: str) -> str:
    return _valid(content_id, content_service.ContentNotFoundError("Content not found."))


def _picture(image_id: str) -> str:
    return _valid(image_id, content_service.ImageNotFoundError("Image not found."))


def _alt_text(alt: str) -> str:
    alt = " ".join(alt.split())
    if len(alt) > 200 or not alt.isprintable():
        raise HTTPException(status_code=422, detail="The image description must be 200 characters or fewer.")
    return alt


def build_router(read_image: Callable) -> APIRouter:
    """``read_image`` is the app's one upload check (type, size and file signature, see main.py)."""
    router = APIRouter()

    def listing(response: Response, admin, section: Optional[str], page_key: Optional[str],
                limit: Optional[int] = None, offset: int = 0):
        response.headers["Cache-Control"] = "no-store"
        if admin:
            found = content_service.list_content(admin.tenant_id, section, page_key)
        else:
            found = content_service.public_content(config.DEFAULT_TENANT_ID, section, page_key)
        response.headers["X-Total-Count"] = str(len(found))
        return found[offset:None if limit is None else offset + limit]

    @router.get("/api/content")
    def list_content(response: Response, section_name: Optional[str] = Query(None, pattern=_SECTIONS),
                     page_key: Optional[str] = Query(None, max_length=64),
                     limit: Optional[int] = Query(None, ge=1, le=100), offset: int = Query(0, ge=0),
                     admin: Optional[auth.Account] = Depends(auth.optional_admin)):
        return listing(response, admin, section_name, page_key, limit, offset)

    @router.get("/api/content/section/{section_name}")
    def section_content(section_name: str, response: Response, page_key: Optional[str] = Query(None, max_length=64),
                        admin: Optional[auth.Account] = Depends(auth.optional_admin)):
        if section_name not in SECTION_NAMES:
            raise content_service.ContentNotFoundError("Content not found.")
        return listing(response, admin, section_name, page_key)

    @router.get("/api/content/preview")
    def preview_content(response: Response, section_name: str = Query(pattern=_SECTIONS),
                        page_key: Optional[str] = Query(None, max_length=64),
                        admin: auth.Account = Depends(auth.require_admin)):
        response.headers["Cache-Control"] = "no-store"
        return content_service.preview_content(admin.tenant_id, section_name, page_key)

    @router.get("/api/content/lookup")
    def lookup_content(response: Response, path: str = Query(min_length=1, max_length=500)):
        response.headers["Cache-Control"] = "no-store"
        return content_service.lookup(config.DEFAULT_TENANT_ID, path)

    @router.put("/api/content/order", response_model=list[ContentOut])
    def order_content(data: ContentOrder, admin: auth.Account = Depends(auth.require_admin)):
        for content_id in data.ids:
            _content(content_id)
        return content_service.reorder(admin.tenant_id, data.ids)

    @router.post("/api/content/publish")
    def publish_page(data: PagePublish, admin: auth.Account = Depends(auth.require_admin)) -> dict:
        return {"published": content_service.publish_page(admin.tenant_id, data.section_name, data.page_key)}

    @router.post("/api/content", response_model=ContentOut, status_code=status.HTTP_201_CREATED)
    def create_content(data: ContentCreate, admin: auth.Account = Depends(auth.require_admin)):
        return content_service.create_content(admin.tenant_id, data)

    @router.get("/api/content/{content_id}")
    def get_content(content_id: str, response: Response,
                    admin: Optional[auth.Account] = Depends(auth.optional_admin)):
        response.headers["Cache-Control"] = "no-store"
        _content(content_id)
        if admin:
            return content_service.get_content(admin.tenant_id, content_id)
        return content_service.get_public_block(config.DEFAULT_TENANT_ID, content_id)

    @router.put("/api/content/{content_id}", response_model=ContentOut)
    def update_content(content_id: str, data: ContentUpdate, admin: auth.Account = Depends(auth.require_admin)):
        return content_service.update_content(admin.tenant_id, _content(content_id), data)

    @router.delete("/api/content/{content_id}", status_code=status.HTTP_204_NO_CONTENT)
    def delete_content(content_id: str, delete_images: bool = False,
                       admin: auth.Account = Depends(auth.require_admin)) -> Response:
        content_service.delete_content(admin.tenant_id, _content(content_id), delete_images)
        return Response(status_code=status.HTTP_204_NO_CONTENT)

    @router.put("/api/content/{content_id}/visibility", response_model=ContentOut)
    def set_visibility(content_id: str, data: ContentVisibility, admin: auth.Account = Depends(auth.require_admin)):
        return content_service.set_visibility(admin.tenant_id, _content(content_id), data.visible)

    @router.post("/api/content/{content_id}/publish", response_model=ContentOut)
    def publish(content_id: str, admin: auth.Account = Depends(auth.require_admin)):
        return content_service.publish(admin.tenant_id, _content(content_id))

    @router.post("/api/content/{content_id}/unpublish", response_model=ContentOut)
    def unpublish(content_id: str, admin: auth.Account = Depends(auth.require_admin)):
        return content_service.unpublish(admin.tenant_id, _content(content_id))

    # -------------------------------------------------------------- the website's pictures

    @router.get("/api/images", response_model=list[ImageOut])
    def list_images(response: Response, admin: auth.Account = Depends(auth.require_admin)):
        response.headers["Cache-Control"] = "no-store"
        return content_service.list_images(admin.tenant_id)

    @router.post("/api/images", response_model=ImageOut, status_code=status.HTTP_201_CREATED)
    def upload_image(image: UploadFile = File(...), alt: str = Form(""),
                     admin: auth.Account = Depends(auth.require_admin)):
        data, content_type = read_image(image)
        if data is None:
            raise HTTPException(status_code=422, detail="Choose an image to upload.")
        return content_service.create_image(admin.tenant_id, data, content_type, image.filename or "", _alt_text(alt))

    @router.put("/api/images/{image_id}", response_model=ImageOut)
    def update_image(image_id: str, image: Optional[UploadFile] = File(None), alt: Optional[str] = Form(None),
                     admin: auth.Account = Depends(auth.require_admin)):
        """Replace the file (everywhere it is used) and/or change its description."""
        _picture(image_id)
        data, content_type = read_image(image)
        return content_service.update_image(
            admin.tenant_id, image_id, data=data, content_type=content_type,
            filename=(image.filename or "") if image else "", alt=None if alt is None else _alt_text(alt))

    @router.delete("/api/images/{image_id}", status_code=status.HTTP_204_NO_CONTENT)
    def delete_image(image_id: str, admin: auth.Account = Depends(auth.require_admin)) -> Response:
        content_service.delete_image(admin.tenant_id, _picture(image_id))
        return Response(status_code=status.HTTP_204_NO_CONTENT)

    return router
