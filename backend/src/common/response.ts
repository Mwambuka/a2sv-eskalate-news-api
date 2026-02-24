import type { Response } from "express";

interface BaseResponse {
  Success: boolean;
  Message: string;
  Object: object | null;
  Errors: string[] | null;
}

interface PaginatedResponse {
  Success: boolean;
  Message: string;
  Object: unknown[];
  PageNumber: number;
  PageSize: number;
  TotalSize: number;
  Errors: null;
}

export function created(res: Response, message: string, object: object | null = null): void {
  const body: BaseResponse = {
    Success: true,
    Message: message,
    Object: object,
    Errors: null,
  };
  res.status(201).json(body);
}

export function ok(res: Response, message: string, object: object | null = null): void {
  const body: BaseResponse = {
    Success: true,
    Message: message,
    Object: object,
    Errors: null,
  };
  res.status(200).json(body);
}

export function fail(
  res: Response,
  statusCode: number,
  message: string,
  errors: string[] = [],
): void {
  const body: BaseResponse = {
    Success: false,
    Message: message,
    Object: null,
    Errors: errors,
  };
  res.status(statusCode).json(body);
}

export function paginated(
  res: Response,
  message: string,
  items: unknown[],
  pageNumber: number,
  pageSize: number,
  totalSize: number,
): void {
  const body: PaginatedResponse = {
    Success: true,
    Message: message,
    Object: items,
    PageNumber: pageNumber,
    PageSize: pageSize,
    TotalSize: totalSize,
    Errors: null,
  };
  res.status(200).json(body);
}
