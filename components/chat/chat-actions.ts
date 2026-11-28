import { createContext } from "react";

export interface ChatActions {
	chatId: string;
	syncFromServer: () => Promise<void>;
	openSetup: () => void;
	sendReply: (text: string) => void;
}

export const ChatActionsContext = createContext<ChatActions | null>(null);
