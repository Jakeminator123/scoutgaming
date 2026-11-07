// A valid project idle policy for idle-policy and live-idle tests. Its IDs are synthetic.
const POLICY = {
  "schemaVersion": 1,
  "familyId": "astrid/idle.ready/ready",
  "base": [
    {
      "videoId": "4a459446-ba3c-0075-04ab-ff6ed0b501a4",
      "weight": 90,
      "durationMs": 3040
    },
    {
      "videoId": "9c8a4ed6-af99-b022-351a-58df8db6ddf8",
      "weight": 10,
      "durationMs": 3040
    }
  ],
  "variants": [
    {
      "videoId": "f5a983d8-877e-317d-7b1c-2f4848c88488",
      "durationMs": 3040,
      "use": "automatic",
      "automatic": {
        "averageEveryMs": 25000,
        "jitterMs": 5000,
        "cooldownMs": 15000,
        "maxPerMinute": 3
      },
      "description": "Neutral blinkning under lyssnande när ingen tydlig känsloreaktion passar."
    },
    {
      "videoId": "090751f3-fab4-327b-c5a2-0294f0de8bfe",
      "durationMs": 3040,
      "use": "manual",
      "automatic": null,
      "description": "Lekfull reaktion på ett vänligt skämt. Inte irritation."
    },
    {
      "videoId": "4b60e48b-cdf4-cd77-6ef0-87af6d6b5b9e",
      "durationMs": 3040,
      "use": "manual",
      "automatic": null,
      "description": "Eftertänksam sidoblick vid fundering. Inte ett obligatoriskt svarsförspel."
    },
    {
      "videoId": "921ae71d-11fa-01ec-f78a-b9ef7d8d7689",
      "durationMs": 3040,
      "use": "openclaw",
      "automatic": null,
      "description": "Endast en tydlig, aktuell förolämpning riktad mot dealern. Aldrig vanlig fråga."
    },
    {
      "videoId": "57be6d81-6fdd-760b-dde8-b600d1e67c25",
      "durationMs": 3042,
      "use": "manual",
      "automatic": null,
      "description": "Varmt leende vid beröm, tack eller ett vänligt och skämtsamt utbyte."
    },
    {
      "videoId": "f87bace8-0c7d-0576-93fd-2279e900bb1a",
      "durationMs": 4250,
      "use": "manual",
      "automatic": null,
      "description": "Diskret gäspning när spelaren själv nämner trötthet. Inte vid vanliga frågor."
    },
    {
      "videoId": "093c2544-ca82-fc1f-3de1-e51e3b9786ea",
      "durationMs": 6042,
      "use": "manual",
      "automatic": null,
      "description": "Kaffepaus. Välj själv när klippet ska spelas."
    },
    {
      "videoId": "98cbdd29-cbee-46cd-2b88-4c398e015607",
      "durationMs": 9042,
      "use": "manual",
      "automatic": null,
      "description": ""
    },
    {
      "videoId": "914f8c03-7d47-a57e-3cb1-418ed46b6887",
      "durationMs": 6042,
      "use": "manual",
      "automatic": null,
      "description": ""
    },
    {
      "videoId": "66153427-8ca1-0bed-c4b3-eafac66872b4",
      "durationMs": 6042,
      "use": "manual",
      "automatic": null,
      "description": ""
    },
    {
      "videoId": "3430694a-02f4-ba84-1a60-6d3afd14d802",
      "durationMs": 6042,
      "use": "manual",
      "automatic": null,
      "description": ""
    },
    {
      "videoId": "620166c3-7ca5-909c-d39d-ce12f5a96952",
      "durationMs": 6042,
      "use": "manual",
      "automatic": null,
      "description": ""
    },
    {
      "videoId": "8a04914a-41a1-32f7-b5cb-586eda417aac",
      "durationMs": 9042,
      "use": "manual",
      "automatic": null,
      "description": ""
    }
  ]
};
export const createIdlePolicyFixture = () => structuredClone(POLICY);
