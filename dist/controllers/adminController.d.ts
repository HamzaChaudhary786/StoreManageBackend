import { Request, Response } from 'express';
export declare const getDashboardStats: (req: Request, res: Response, next: import("express").NextFunction) => void;
export declare const getSalesReportData: (req: Request, res: Response, next: import("express").NextFunction) => void;
export declare const exportSalesReport: (req: Request, res: Response, next: import("express").NextFunction) => void;
export declare const getNotifications: (req: Request, res: Response, next: import("express").NextFunction) => void;
export declare const getUnreadNotificationCount: (req: Request, res: Response, next: import("express").NextFunction) => void;
export declare const markAsRead: (req: Request, res: Response, next: import("express").NextFunction) => void;
export declare const markAllAsRead: (req: Request, res: Response, next: import("express").NextFunction) => void;
export declare const createNotification: (title: string, message: string, type?: string) => Promise<{
    id: string;
    createdAt: Date;
    title: string;
    message: string;
    isRead: boolean;
    type: string;
}>;
export declare const getInventoryValue: (req: Request, res: Response, next: import("express").NextFunction) => void;
//# sourceMappingURL=adminController.d.ts.map