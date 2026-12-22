ALTER TABLE `tracks` ADD `search_text` text DEFAULT '' NOT NULL;--> statement-breakpoint
UPDATE `tracks` SET `search_text` = lower(`title` || char(10) || `artist` || char(10) || `album`);--> statement-breakpoint
UPDATE `tracks` SET `search_text` = replace(replace(replace(replace(replace(replace(replace(replace(`search_text`,'À','à'),'Á','á'),'Â','â'),'Ã','ã'),'Ä','ä'),'Å','å'),'Æ','æ'),'Ç','ç');--> statement-breakpoint
UPDATE `tracks` SET `search_text` = replace(replace(replace(replace(replace(replace(replace(replace(`search_text`,'È','è'),'É','é'),'Ê','ê'),'Ë','ë'),'Ì','ì'),'Í','í'),'Î','î'),'Ï','ï');--> statement-breakpoint
UPDATE `tracks` SET `search_text` = replace(replace(replace(replace(replace(replace(replace(replace(`search_text`,'Ð','ð'),'Ñ','ñ'),'Ò','ò'),'Ó','ó'),'Ô','ô'),'Õ','õ'),'Ö','ö'),'Ø','ø');--> statement-breakpoint
UPDATE `tracks` SET `search_text` = replace(replace(replace(replace(replace(replace(replace(replace(`search_text`,'Ù','ù'),'Ú','ú'),'Û','û'),'Ü','ü'),'Ý','ý'),'Þ','þ'),'Œ','œ'),'Š','š');--> statement-breakpoint
UPDATE `tracks` SET `search_text` = replace(replace(`search_text`,'Ž','ž'),'Ÿ','ÿ');