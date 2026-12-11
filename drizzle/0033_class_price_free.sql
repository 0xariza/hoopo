ALTER TABLE "classes" DROP CONSTRAINT "classes_price_check";--> statement-breakpoint
ALTER TABLE "classes" ADD CONSTRAINT "classes_price_check" CHECK ("classes"."price_toman" >= 0);