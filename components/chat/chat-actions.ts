import { createContext } from "react";

interface ChatActions {
	chatId: string;
	syncFromServer: () => Promise<void>;
	openSetup: () => void;
	sendReply: (text: string) => void;
}

export const ChatActionsContext = createContext<ChatActions | null>(null);
